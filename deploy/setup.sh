#!/usr/bin/env bash
# One-shot provisioning helper for an Oracle Cloud Ubuntu 22.04/24.04 VM.
# Run as root from a checkout/unpacked copy of the repo: sudo bash deploy/setup.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/samhita}"
DOMAIN="${DOMAIN:-samhita.example.com}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ $EUID -ne 0 ]]; then echo "Run with sudo: sudo bash deploy/setup.sh" >&2; exit 1; fi

echo "==> Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y python3 python3-venv python3-pip nginx curl ca-certificates rsync ufw

# Node.js 20 LTS (NodeSource) if missing/too old
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "==> Creating samhita user and directories"
id -u samhita >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin samhita
mkdir -p "$APP_DIR" /etc/samhita
rsync -a --delete --exclude node_modules --exclude .venv --exclude .next --exclude 'backend/data' --exclude 'backend/storage' --exclude '.git' "$SRC_DIR/" "$APP_DIR/"
mkdir -p "$APP_DIR/backend/data" "$APP_DIR/backend/storage"
chown -R samhita:samhita "$APP_DIR"
chmod 700 "$APP_DIR/backend/data" "$APP_DIR/backend/storage"

echo "==> Python backend"
cd "$APP_DIR/backend"
sudo -u samhita python3 -m venv .venv
sudo -u samhita .venv/bin/pip install --upgrade pip
sudo -u samhita .venv/bin/pip install -r requirements.txt

echo "==> Frontend build"
cd "$APP_DIR/frontend"
if [[ ! -d node_modules ]]; then sudo -u samhita npm ci; fi
sudo -u samhita npm run build

echo "==> Environment files"
if [[ ! -f /etc/samhita/backend.env ]]; then
  cp "$APP_DIR/deploy/backend.env.example" /etc/samhita/backend.env
  JWT="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
  FEK="$("$APP_DIR/backend/.venv/bin/python" -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')"
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${JWT}|" /etc/samhita/backend.env
  sed -i "s|^FERNET_KEY=.*|FERNET_KEY=${FEK}|" /etc/samhita/backend.env
  APW="$(python3 -c 'import secrets; print("Samhita-" + secrets.token_urlsafe(14) + "!9")')"
  sed -i "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=${APW}|" /etc/samhita/backend.env
  sed -i "s|^CORS_ORIGINS=.*|CORS_ORIGINS=https://${DOMAIN}|" /etc/samhita/backend.env
  sed -i "s|^PUBLIC_BASE_URL=.*|PUBLIC_BASE_URL=https://${DOMAIN}|" /etc/samhita/backend.env
  echo "!!  Admin portal login is admin / ${APW} (stored in /etc/samhita/backend.env)."
  echo "!!  Edit /etc/samhita/backend.env (DEMO_PASSWORD, API keys) before going live."
fi
if [[ ! -f /etc/samhita/frontend.env ]]; then
  cp "$APP_DIR/deploy/frontend.env.example" /etc/samhita/frontend.env
fi
chown root:samhita /etc/samhita/backend.env /etc/samhita/frontend.env
chmod 640 /etc/samhita/backend.env /etc/samhita/frontend.env

echo "==> systemd services"
cp "$APP_DIR/deploy/vaidh-backend.service" /etc/systemd/system/vaidh-backend.service
cp "$APP_DIR/deploy/vaidh-frontend.service" /etc/systemd/system/vaidh-frontend.service
systemctl daemon-reload
systemctl enable --now vaidh-backend vaidh-frontend

echo "==> Seed database (only if empty)"
if [[ ! -f "$APP_DIR/backend/data/vaidh.db" ]]; then
  cd "$APP_DIR/backend"
  sudo -u samhita .venv/bin/python -m app.cli seed || true
  systemctl restart vaidh-backend
fi

echo "==> nginx"
sed "s/samhita.example.com/${DOMAIN}/g" "$APP_DIR/deploy/nginx-samhita.conf" > /etc/nginx/sites-available/samhita.conf
ln -sf /etc/nginx/sites-available/samhita.conf /etc/nginx/sites-enabled/samhita.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "==> Firewall (Oracle Cloud: also open 80/443 in the VCN Security List)"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

cat <<MSG
Done.
  - Edit /etc/samhita/backend.env (DEMO_PASSWORD, ADMIN_PASSWORD, optional AI/Exa/email keys), then:
      systemctl restart vaidh-backend
  - Point DNS A record for ${DOMAIN} to this VM's public IP.
  - Enable HTTPS (Let's Encrypt):
      apt-get install -y certbot python3-certbot-nginx
      certbot --nginx -d ${DOMAIN}
  - Health check: curl -s http://127.0.0.1:8000/api/health
  - Employee workspace: http://${DOMAIN}/login (demo password: DEMO_PASSWORD)
  - Restricted admin portal: http://${DOMAIN}/admin/login (username: admin; password: ADMIN_PASSWORD)
MSG
