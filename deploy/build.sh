#!/usr/bin/env bash
# ساخت بسته سرور (برنامه + کتابخانه‌ها + Node) تا روی سرور به npm و GitHub نیازی نباشد
#   deploy/build.sh خروجی.tar.gz
set -Eeuo pipefail
OUT=$(realpath -m "${1:?نام فایل خروجی را بنویسید}"); ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
P="$W/maleksabet-server"; mkdir -p "$P/app" "$P/node/bin"
cd "$ROOT"
git archive HEAD server.js package.json package-lock.json src public scripts deploy/server | tar -x -C "$P/app"
(cd "$P/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)
B=https://nodejs.org/dist/latest-v22.x
F=$(curl -fsS "$B/SHASUMS256.txt" | awk '/linux-x64.tar.xz$/{print $2}')
curl -fsS -o "$W/$F" "$B/$F"
(cd "$W" && curl -fsS "$B/SHASUMS256.txt" | grep " $F\$" | sha256sum -c -)
tar -xJf "$W/$F" -C "$P/node/bin" --strip-components=2 "${F%.tar.xz}/bin/node"
mv "$P/app/deploy/server/install.sh" "$P/install.sh"; cp "$P/app/deploy/server/README.md" "$P/راهنما.md"
chmod +x "$P/install.sh" "$P"/app/deploy/server/*.sh
tar -czf "$OUT" -C "$W" maleksabet-server
ls -lh "$OUT"
