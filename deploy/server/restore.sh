#!/usr/bin/env bash
# بازگرداندن یک پشتیبان: sudo maleksabet-restore /var/backups/maleksabet/db-....dump
# پیش از بازگردانی، از وضعیت فعلی هم یک پشتیبان گرفته می‌شود.
set -Eeuo pipefail
[ "$(id -u)" = 0 ] || { echo "با sudo اجرا کنید"; exit 1; }
FILE=$(readlink -f "${1:-}" 2>/dev/null || true)
[ -f "$FILE" ] || { echo "فایل پشتیبان را بنویسید. فایل‌های موجود:"; ls -1 /var/backups/maleksabet/*.dump 2>/dev/null || true; exit 1; }
pg_restore --list "$FILE" | grep "TABLE DATA public records" > /dev/null || { echo "این فایل پشتیبان سایت نیست"; exit 1; }
read -rp "همه داده‌های فعلی با «$(basename "$FILE")» جایگزین می‌شود. برای ادامه yes بنویسید: " a
[ "$a" = yes ] || { echo "لغو شد"; exit 1; }
DB=$(sed -n 's/^DATABASE_URL=//p' /etc/maleksabet/env | tail -1)
# کپی جدا، چون پشتیبان‌گیری بعدی ممکن است همین فایل را به‌عنوان قدیمی حذف کند
TMP=$(mktemp /tmp/msrestore.XXXXXX); trap 'rm -f "$TMP"; systemctl start maleksabet' EXIT
cp "$FILE" "$TMP"
systemctl stop maleksabet
runuser -u maleksabet -- /opt/maleksabet/current/deploy/server/backup.sh
pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$DB" "$TMP"
echo "بازگردانی انجام شد و سایت دوباره روشن می‌شود."
