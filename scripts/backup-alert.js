'use strict';
// پیامک «پشتیبان‌گیری ناموفق» به مدیرها (systemd هنگام شکست پشتیبان‌گیری اجرا می‌کند)
const store = require('../src/store');
const smsir = require('../src/smsir');
const notify = require('../src/notify');
(async () => {
  const s = store.get();
  console.log(await notify.adminAlert('admin_backup_failed', {}, await s.settings(), await smsir.settings(s)));
  await s.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
