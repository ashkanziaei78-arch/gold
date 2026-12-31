#!/usr/bin/env bash
# پشتیبان شبانه پایگاه داده. نگهداری: ۱۴ شب آخر + اول هر ماه تا ۶ ماه
set -Eeuo pipefail
umask 077
ENV_FILE=${ENV_FILE:-/etc/maleksabet/env}
val() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
DIR=$(val BACKUP_DIR); DIR=${DIR:-/var/backups/maleksabet}
DB=$(val DATABASE_URL); REMOTE=$(val BACKUP_REMOTE)
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ); OUT="$DIR/db-$(date +%Y-%m-%d_%H%M%S).dump"
status() { printf '{"at":"%s","ok":%s,"bytes":%s}\n' "$NOW" "$1" "$2" > "$DIR/last.json.tmp"; mv "$DIR/last.json.tmp" "$DIR/last.json"; }
trap 'rm -f "$OUT.part"; status false 0; echo "پشتیبان‌گیری ناموفق بود" >&2' ERR

[ -n "$DB" ] || { echo "DATABASE_URL خالی است" >&2; false; }
pg_dump --format=custom --no-owner --no-privileges --dbname="$DB" --file="$OUT.part"
# فایل باید واقعاً خواندنی باشد و جدول داده‌ها را داشته باشد
pg_restore --list "$OUT.part" | grep "TABLE DATA public records" > /dev/null
pg_restore --file=/dev/null "$OUT.part"
mv "$OUT.part" "$OUT"
[ "$(date +%d)" != 01 ] || cp "$OUT" "$DIR/monthly-$(date +%Y-%m).dump"

# نسخه دوم روی سرور دیگر (اختیاری): BACKUP_REMOTE=user@host:/path
if [ -n "$REMOTE" ]; then rsync -a -e "ssh -o BatchMode=yes" "$OUT" "$REMOTE/"; fi

# حذف قدیمی‌ها فقط بعد از موفقیت؛ همیشه دست‌کم ۱۴ نسخه آخر می‌ماند
find "$DIR" -maxdepth 1 -name 'db-*.dump' | sort -r | tail -n +15 | xargs -r rm -f
find "$DIR" -maxdepth 1 -name 'monthly-*.dump' | sort -r | tail -n +7 | xargs -r rm -f
status true "$(stat -c %s "$OUT")"
echo "پشتیبان گرفته شد: $OUT"
