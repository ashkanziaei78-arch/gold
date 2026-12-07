'use strict';
// ذخیره‌سازی ساده مبتنی بر فایل JSON با نوشتن اتمیک.
// برای حجم بالا می‌توان همین رابط را با PostgreSQL/MySQL جایگزین کرد.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const DEFAULTS = {
  users: [],
  orders: [],
  coins: [],
  settings: {
    // اختلاف قیمت (درصد) نسبت به نرخ پایه منبع
    margins: {
      licensed: { buy: 0.3, sell: 0.3 },   // همکاران دارای مجوز
      retail: { buy: 1.0, sell: 1.5 },     // مشتریان بدون مجوز
    },
    // قیمت دستی؛ در صورت خطای منبع یا برای جایگزینی استفاده می‌شود
    manualPrices: {},
    useManualOnly: false,
    tradingOpen: true,
    notice: '',
  },
};

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(dir, { recursive: true });
    this.data = this._load();
  }

  _load() {
    if (!fs.existsSync(this.file)) return structuredClone(DEFAULTS);
    const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    const merged = { ...structuredClone(DEFAULTS), ...raw };
    merged.settings = { ...DEFAULTS.settings, ...(raw.settings || {}) };
    merged.settings.margins = { ...DEFAULTS.settings.margins, ...(raw.settings?.margins || {}) };
    return merged;
  }

  save() {
    const tmp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  id(prefix) {
    return prefix + '_' + crypto.randomBytes(6).toString('hex');
  }
}

let instance;
module.exports = {
  get: () => (instance ||= new Store(config.dataDir)),
  // برای تست
  _reset: (dir) => (instance = new Store(dir)),
};
