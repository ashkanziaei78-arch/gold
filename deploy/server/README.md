# راهنمای نصب سایت ملک ثابت روی سرور ایرانی

این بسته برای **سرور مجازی (VPS)** با Ubuntu 24.04 و دسترسی root است. روی هاست اشتراکی نصب نمی‌شود.
پیشنهاد: ۲ هسته، ۴ گیگ رم، ۵۰ گیگ SSD، یک IP ثابت ایران.

## ۱) نصب

فایل بسته را روی سرور بفرستید و این‌ها را اجرا کنید:

```bash
tar -xzf maleksabet-server.tar.gz
```

```bash
cd maleksabet-server && sudo ./install.sh maleksabettala.ir
```

نصب‌کننده رمز مدیر اصلی را می‌پرسد. بقیه رمزها خودکار ساخته می‌شوند و در `/etc/maleksabet/env` می‌مانند.
برنامه و Node داخل بسته‌اند؛ PostgreSQL و nginx از مخزن Ubuntu نصب می‌شوند، پس مخزن Ubuntu سرور باید کار کند.

## ۲) دامنه و SSL

در پنل دامنه، رکورد A برای `maleksabettala.ir` و `www` را روی IP سرور بگذارید. بعد:

```bash
sudo certbot --nginx --redirect --hsts -d maleksabettala.ir -d www.maleksabettala.ir
```

اگر certbot از داخل ایران جواب نداد، گواهی SSL را از شرکت هاست بگیرید و در `/etc/nginx/sites-available/maleksabet` تنظیم کنید.
تا SSL نصب نشود، ورود به پنل و حساب‌ها کار نمی‌کند.

## ۳) انتقال داده‌های سایت فعلی

در پنل سایت فعلی: «مدیران و دسترسی» ← «دانلود همه داده‌ها». فایل را روی سرور بفرستید:

```bash
sudo install -m 640 -g maleksabet maleksabet-data-*.jsonl /etc/maleksabet/data.jsonl
```

```bash
cd /opt/maleksabet/current && sudo -u maleksabet node/bin/node scripts/data-import.js /etc/maleksabet/data.jsonl
```

```bash
sudo rm /etc/maleksabet/data.jsonl
```

کلید پیامک، درگاه و API در این فایل نیست و باید در پنل سرور جدید دوباره وارد شود.

## ۴) بعد از نصب، در پنل

1. **پیامک:** کلید sms.ir، شماره خط، قالب کد ورود و شماره مدیرها. تا این کار نشود مشتری نمی‌تواند وارد شود.
2. **API قیمت (زریار):** اول IP سرور را به زریار بدهید تا ثبت کنند. در پنل نوع اتصال را «زریار» بگذارید، آدرس پایه، نام کاربری، رمز و واحد پول را بزنید، «آزمایش بدون ذخیره» را اجرا کنید، قیمت‌ها را با زریار مقایسه کنید و بعد ذخیره کنید.
3. **درگاه پرداخت:** اطلاعات به‌پرداخت؛ IP سرور و دامنه باید نزد به‌پرداخت ثبت شده باشد.
4. **مدیران و دسترسی:** حساب بقیه مدیرها.

## پشتیبان شبانه

هر شب ساعت ۳:۲۰ تهران در `/var/backups/maleksabet` گرفته و بررسی می‌شود. ۱۴ شب آخر و اول هر ماه تا ۶ ماه می‌ماند. اگر ناموفق باشد به مدیرها پیامک می‌رود.

گرفتن پشتیبان همین حالا:

```bash
sudo systemctl start maleksabet-backup && sudo ls -lh /var/backups/maleksabet
```

بازگرداندن:

```bash
sudo maleksabet-restore /var/backups/maleksabet/نام-فایل.dump
```

**مهم:** این نسخه‌ها روی همان سرور هستند. اگر خود سرور از بین برود آن‌ها هم می‌روند. در `/etc/maleksabet/env` مقدار `BACKUP_REMOTE` را روی یک سرور دیگر بگذارید (با کلید SSH کاربر maleksabet) یا پشتیبان شرکت هاست را هم فعال کنید.

## به‌روزرسانی

بسته جدید را باز کنید و دوباره `sudo ./install.sh` را اجرا کنید. تنظیمات و داده‌ها می‌مانند و اگر نسخه جدید بالا نیاید، نسخه قبلی برمی‌گردد.

## عیب‌یابی

```bash
sudo journalctl -u maleksabet -n 50 --no-pager
```

```bash
curl -s http://127.0.0.1:3000/api/health
```

تغییر رمز مدیر اصلی: مقدار `ADMIN_PASSWORD` را در `/etc/maleksabet/env` عوض کنید و `sudo systemctl restart maleksabet` بزنید.
