'use strict';
// لایه ذخیره‌سازی با دو پیاده‌سازی:
//  - PostgreSQL (Neon) وقتی DATABASE_URL تنظیم شده باشد (لازم برای Vercel)
//  - فایل JSON محلی برای توسعه
// هر رکورد: (kind, id) → data (JSON)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const DEFAULT_SETTINGS = {
  margins: {
    licensed: { buy: 0.3, sell: 0.3 }, // همکاران دارای مجوز
    retail: { buy: 1.0, sell: 1.5 },   // مشتریان بدون مجوز
  },
  manualPrices: {},
  useManualOnly: false,
  tradingOpen: true,  // کلید اصلی معاملات
  buyOpen: true,      // فروش به مشتری (خرید مشتری و فروشگاه)
  sellOpen: true,     // خرید از مشتری (فروش مشتری به مجموعه)
  notice: '',
  retailOrderCap: 1_000_000_000,
  meltedClicks: 0,
};

const byNewest = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

// ---------------- فایل JSON ----------------
class FileBackend {
  constructor(dir) {
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(dir, { recursive: true });
    this.data = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    // سازگاری با نسخه قبلی (users/orders/coins به صورت آرایه)
    for (const [kind, key] of [['user', 'users'], ['order', 'orders'], ['coin', 'coins']]) {
      if (Array.isArray(this.data[key])) {
        this.data[kind] = Object.fromEntries(this.data[key].map((x) => [kind === 'coin' ? x.code : x.id, x]));
        delete this.data[key];
      }
    }
    if (this.data.settings && !this.data.setting) { this.data.setting = { main: this.data.settings }; delete this.data.settings; }
  }
  _flush() {
    const tmp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  _bucket(kind) { return (this.data[kind] ||= {}); }
  async get(kind, id) { const v = this._bucket(kind)[id]; return v ? structuredClone(v) : null; }
  async put(kind, id, data) { this._bucket(kind)[id] = structuredClone(data); this._flush(); }
  async del(kind, id) { delete this._bucket(kind)[id]; this._flush(); }
  async list(kind, { limit = 1000 } = {}) { return Object.values(this._bucket(kind)).sort(byNewest).slice(0, limit).map((x) => structuredClone(x)); }
  async findBy(kind, field, value, { limit = 1000 } = {}) { return (await this.list(kind, { limit: Infinity })).filter((x) => x[field] === value).slice(0, limit); }
  async count(kind) { return Object.keys(this._bucket(kind)).length; }
  async incr(kind, id, field, extra = {}) {
    const x = this._bucket(kind)[id];
    if (!x) return null;
    const prev = structuredClone(x);
    x[field] = (x[field] || 0) + 1;
    Object.assign(x, extra);
    this._flush();
    return prev;
  }
}

// ---------------- PostgreSQL (Neon) ----------------
class PgBackend {
  constructor(url) {
    const { neon } = require('@neondatabase/serverless');
    this.sql = neon(url);
    this.ready = null;
  }
  init() {
    return (this.ready ||= (async () => {
      await this.sql`CREATE TABLE IF NOT EXISTS records (
        kind text NOT NULL, id text NOT NULL, data jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (kind, id))`;
      await this.sql`CREATE INDEX IF NOT EXISTS records_kind_created ON records (kind, created_at DESC)`;
      await this.sql`CREATE INDEX IF NOT EXISTS records_user_mobile ON records ((data->>'mobile')) WHERE kind = 'user'`;
      await this.sql`CREATE INDEX IF NOT EXISTS records_coin_barcode ON records ((data->>'barcode')) WHERE kind = 'coin'`;
      await this.sql`CREATE INDEX IF NOT EXISTS records_order_user ON records ((data->>'userId')) WHERE kind = 'order'`;
    })().catch((e) => { this.ready = null; throw e; }));
  }
  async get(kind, id) { await this.init(); const r = await this.sql`SELECT data FROM records WHERE kind=${kind} AND id=${id}`; return r[0]?.data ?? null; }
  async put(kind, id, data) {
    await this.init();
    await this.sql`INSERT INTO records (kind, id, data) VALUES (${kind}, ${id}, ${JSON.stringify(data)}::jsonb)
      ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data`;
  }
  async del(kind, id) { await this.init(); await this.sql`DELETE FROM records WHERE kind=${kind} AND id=${id}`; }
  async list(kind, { limit = 1000 } = {}) { await this.init(); return (await this.sql`SELECT data FROM records WHERE kind=${kind} ORDER BY created_at DESC LIMIT ${limit}`).map((r) => r.data); }
  async findBy(kind, field, value, { limit = 1000 } = {}) {
    await this.init();
    return (await this.sql`SELECT data FROM records WHERE kind=${kind} AND data->>${field} = ${String(value)} ORDER BY created_at DESC LIMIT ${limit}`).map((r) => r.data);
  }
  async count(kind) { await this.init(); return Number((await this.sql`SELECT count(*)::int AS n FROM records WHERE kind=${kind}`)[0].n); }
  // افزایش اتمیک یک شمارنده؛ مقدار قبلی رکورد را برمی‌گرداند
  async incr(kind, id, field, extra = {}) {
    await this.init();
    const r = await this.sql`WITH prev AS (SELECT data FROM records WHERE kind=${kind} AND id=${id} FOR UPDATE)
      UPDATE records SET data = records.data || jsonb_build_object(${field}::text, COALESCE((records.data->>${field})::int, 0) + 1) || ${JSON.stringify(extra)}::jsonb
      FROM prev WHERE records.kind=${kind} AND records.id=${id} RETURNING prev.data AS before`;
    return r[0]?.before ?? null;
  }
}

class Store {
  constructor(backend) { this.b = backend; }
  id(prefix) { return prefix + '_' + crypto.randomBytes(6).toString('hex'); }
  get(...a) { return this.b.get(...a); }
  put(...a) { return this.b.put(...a); }
  del(...a) { return this.b.del(...a); }
  list(...a) { return this.b.list(...a); }
  findBy(...a) { return this.b.findBy(...a); }
  count(...a) { return this.b.count(...a); }
  incr(...a) { return this.b.incr(...a); }
  async findOne(kind, field, value) { return (await this.b.findBy(kind, field, value, { limit: 1 }))[0] || null; }
  async settings() {
    const s = (await this.b.get('setting', 'main')) || {};
    return { ...structuredClone(DEFAULT_SETTINGS), ...s, margins: { ...DEFAULT_SETTINGS.margins, ...(s.margins || {}) } };
  }
  saveSettings(s) { return this.b.put('setting', 'main', s); }
}

let instance;
function create() {
  if (config.databaseUrl) return new Store(new PgBackend(config.databaseUrl));
  return new Store(new FileBackend(config.dataDir));
}
module.exports = { get: () => (instance ||= create()), DEFAULT_SETTINGS };
