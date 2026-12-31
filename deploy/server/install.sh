#!/usr/bin/env bash
# نصب یا به‌روزرسانی سایت ملک ثابت روی Ubuntu 22.04 یا 24.04
#   sudo ./install.sh maleksabettala.ir
# اجرای دوباره با بسته جدید = به‌روزرسانی؛ تنظیمات و داده‌ها دست نمی‌خورند و اگر نسخه جدید بالا نیاید، نسخه قبلی برمی‌گردد.
set -Eeuo pipefail
trap 'echo "نصب در خط $LINENO متوقف شد." >&2' ERR
[ "$(id -u)" = 0 ] || { echo "با sudo اجرا کنید"; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "این بسته برای سرور x86_64 است"; exit 1; }
SRC=$(cd "$(dirname "$0")" && pwd)
[ -x "$SRC/node/bin/node" ] && [ -f "$SRC/app/server.js" ] || { echo "install.sh را از داخل بسته بازشده اجرا کنید"; exit 1; }
ETC=/etc/maleksabet; ENV_FILE=$ETC/env; BASE=/opt/maleksabet; BK=/var/backups/maleksabet; PORT=3000
DOMAIN=${1:-$(sed -n 's#^SITE_URL=https\?://##p' "$ENV_FILE" 2>/dev/null || true)}
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "دامنه را بنویسید: sudo ./install.sh maleksabettala.ir"; exit 1; }

echo "== ۱) نصب PostgreSQL، nginx و certbot"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq postgresql postgresql-client nginx certbot python3-certbot-nginx rsync openssl curl
systemctl enable --now postgresql

echo "== ۲) کاربر و پوشه‌ها"
id maleksabet >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --shell /usr/sbin/nologin maleksabet
install -d -m 755 "$BASE" "$BASE/releases"
install -d -m 750 -g maleksabet "$ETC"
install -d -m 700 -o maleksabet -g maleksabet "$BK"

if [ ! -f "$ENV_FILE" ]; then
  echo "== ۳) تنظیمات اولیه"
  while :; do
    read -rsp "رمز مدیر اصلی پنل (حداقل ۱۰ حرف، بدون فاصله و گیومه): " PW; echo
    read -rsp "تکرار رمز: " PW2; echo
    [ "$PW" = "$PW2" ] || { echo "دو رمز یکی نیستند."; continue; }
    [[ ${#PW} -ge 10 && "$PW" != *[[:space:]\"\'\\]* ]] && break
    echo "رمز مناسب نیست."
  done
  DBPW=$(openssl rand -hex 24)
  cd /
  if [ "$(runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='maleksabet'")" != 1 ]; then runuser -u postgres -- createuser maleksabet; fi
  runuser -u postgres -- psql -q -v ON_ERROR_STOP=1 <<< "ALTER ROLE maleksabet LOGIN PASSWORD '$DBPW';"
  if [ "$(runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname='maleksabet'")" != 1 ]; then runuser -u postgres -- createdb -O maleksabet -E UTF8 -T template0 maleksabet; fi
  PGPORT_=$(runuser -u postgres -- psql -tAc 'SHOW port')
  ( umask 077; cat > "$ENV_FILE.new" <<CONF
NODE_ENV=production
HOST=127.0.0.1
PORT=$PORT
SITE_URL=https://$DOMAIN
DATABASE_URL=postgresql://maleksabet:$DBPW@127.0.0.1:$PGPORT_/maleksabet
SESSION_SECRET=$(openssl rand -hex 32)
ADMIN_PASSWORD=$PW
BACKUP_DIR=$BK
# نسخه دوم پشتیبان روی سرور دیگر (اختیاری)، مثل backup@1.2.3.4:/backups
BACKUP_REMOTE=
CONF
  )
  chown root:maleksabet "$ENV_FILE.new"; chmod 640 "$ENV_FILE.new"; mv "$ENV_FILE.new" "$ENV_FILE"
  unset PW PW2 DBPW
else
  echo "== ۳) تنظیمات قبلی حفظ شد؛ پیش از به‌روزرسانی پشتیبان گرفته می‌شود"
  runuser -u maleksabet -- "$SRC/app/deploy/server/backup.sh" 2>/dev/null || runuser -u maleksabet -- "$BASE/current/deploy/server/backup.sh"
fi

echo "== ۴) کپی برنامه"
REL="$BASE/releases/$(date +%Y%m%d-%H%M%S)"; OLD=$(readlink -f "$BASE/current" 2>/dev/null || true)
install -d "$REL"; cp -r "$SRC/app/." "$REL/"; cp -r "$SRC/node" "$REL/node"
ln -s "$ENV_FILE" "$REL/.env"
chown -R root:root "$REL"; chmod -R u=rwX,go=rX "$REL"; chmod 755 "$REL"/deploy/server/*.sh "$REL/node/bin/node"
ln -sfn "$REL" "$BASE/current"
ln -sfn "$BASE/current/deploy/server/restore.sh" /usr/local/sbin/maleksabet-restore

echo "== ۵) سرویس‌ها و پشتیبان شبانه"
install -m 644 "$REL"/deploy/server/systemd/* /etc/systemd/system/
systemctl daemon-reload
systemctl enable maleksabet maleksabet-backup.timer
systemctl restart maleksabet maleksabet-backup.timer
healthy() { for _ in $(seq 30); do curl -fs "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q '"db":"ok"' && return 0; sleep 1; done; return 1; }
if ! healthy; then
  echo "نسخه جدید بالا نیامد. گزارش: journalctl -u maleksabet -n 50" >&2
  if [ -n "$OLD" ] && [ "$OLD" != "$REL" ]; then ln -sfn "$OLD" "$BASE/current"; systemctl restart maleksabet; echo "نسخه قبلی برگردانده شد." >&2; fi
  exit 1
fi
ls -1d "$BASE"/releases/* | sort -r | tail -n +4 | xargs -r rm -rf

echo "== ۶) nginx"
SITE=/etc/nginx/sites-available/maleksabet
if [ ! -f "$SITE" ]; then sed "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$PORT/g" "$REL/deploy/server/nginx.conf" > "$SITE"; fi
# سرور بدون IPv6: خط [::] باعث خطای nginx می‌شود. صفحه پیش‌فرض nginx هم لازم نیست (فقط لینک آن برداشته می‌شود)
[ -e /proc/net/if_inet6 ] || sed -i '/listen \[::\]/d' "$SITE"
[ ! -L /etc/nginx/sites-enabled/default ] || rm /etc/nginx/sites-enabled/default
ln -sfn "$SITE" /etc/nginx/sites-enabled/maleksabet
nginx -t
systemctl enable nginx; systemctl reload-or-restart nginx

echo
echo "سایت روی سرور بالا آمد."
echo "قدم بعد، وقتی دامنه به IP این سرور وصل شد: sudo certbot --nginx --redirect --hsts -d $DOMAIN -d www.$DOMAIN"
echo "تا SSL نصب نشود، ورود به حساب و پنل کار نمی‌کند."
