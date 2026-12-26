'use strict';
// نشانی فایل‌های CSS و JS را با اثر انگشت محتوا (?v=...) به‌روز می‌کند تا مرورگر بتواند
// آن‌ها را طولانی کش کند و با هر تغییر، نسخه تازه را فوراً بگیرد.
// اجرا: node scripts/stamp.js   (با --check فقط بررسی می‌کند و در صورت کهنه بودن خطا می‌دهد)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const pub = path.join(root, 'public');
const targets = [
  ...fs.readdirSync(pub).filter((f) => f.endsWith('.html')).map((f) => path.join(pub, f)),
  ...fs.readdirSync(path.join(root, 'src/views')).filter((f) => f.endsWith('.html')).map((f) => path.join(root, 'src/views', f)),
  path.join(root, 'src/pages.js'),
];
const hashOf = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(pub, rel))).digest('hex').slice(0, 10);
const RE = /((?:href|src)=")\/((?:css|js)\/[\w.-]+\.(?:css|js))(?:\?v=[\w]+)?(")/g;

function stamp(check) {
  const stale = [];
  for (const file of targets) {
    const src = fs.readFileSync(file, 'utf8');
    const out = src.replace(RE, (m, a, rel, z) => (fs.existsSync(path.join(pub, rel)) ? `${a}/${rel}?v=${hashOf(rel)}${z}` : m));
    if (out !== src) { stale.push(path.relative(root, file)); if (!check) fs.writeFileSync(file, out); }
  }
  return stale;
}
module.exports = stamp;
if (require.main === module) {
  const check = process.argv.includes('--check');
  const stale = stamp(check);
  if (check && stale.length) { console.error('Asset versions are stale; run: node scripts/stamp.js\n  ' + stale.join('\n  ')); process.exit(1); }
  console.log(stale.length ? 'stamped: ' + stale.join(', ') : 'asset versions up to date');
}
