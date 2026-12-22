# Oracle Cloud VM deployment (Ubuntu 22.04 / 24.04)

This sets up Samhita as two managed services behind nginx:

- **FastAPI backend** — `127.0.0.1:8000` (`vaidh-backend.service`)
- **Next.js frontend** — `127.0.0.1:3000` (`vaidh-frontend.service`)
- **nginx** — public `80`/`443`: `/api/` and `/ws/` → backend, everything else → frontend

## 1. Create the VM

1. In Oracle Cloud Console → **Compute → Instances → Create instance**.
2. Choose **Ubuntu 22.04** or **24.04** (VM.Standard.A1.Flex or VM.Standard.E2.1.Micro both work; 1 GB RAM is enough with a swap file).
3. Save/download the SSH key.
4. After creation, open the **VCN Security List** (or NSG) and add ingress rules for TCP **80** and **443** from `0.0.0.0/0` (SSH 22 is open by default). Oracle's Ubuntu images also ship with local firewall rules — `deploy/setup.sh` runs `ufw allow` for 22/80/443.
5. Optionally add 2 GB swap on small instances:
   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

## 2. Copy the project and run setup

From your laptop:

```bash
# Archive the project without local environments/build output
tar --exclude node_modules --exclude .venv --exclude .next --exclude backend/data --exclude backend/storage -czf samhita.tgz .
scp samhita.tgz ubuntu@<VM_PUBLIC_IP>:/home/ubuntu/
```

On the VM:

```bash
tar -xzf samhita.tgz -C samhita-src   # create the dir first: mkdir -p samhita-src
sudo DOMAIN=your.domain.example bash samhita-src/deploy/setup.sh
```

`setup.sh` installs Python/Node/nginx, creates a `samhita` system user, builds the frontend, writes systemd units, generates secrets, seeds the DB if missing, and configures nginx. It does **not** overwrite an existing `/etc/samhita/backend.env`.

## 3. Configure secrets

```bash
sudo nano /etc/samhita/backend.env
```

Set at least:

- `JWT_SECRET` and `FERNET_KEY` (auto-generated if blank — keep them stable, or existing sessions/encrypted keys break)
- `DEMO_PASSWORD` (replace the default demo password before exposing the site)
- `ADMIN_PASSWORD` (the dedicated **`/admin/login`** password; `setup.sh` generates a random one on a fresh server — change it if you copied an old env file)
- `CORS_ORIGINS` and `PUBLIC_BASE_URL` to your `https://<domain>`
- Optional: `NVIDIA_API_KEY` / `GROQ_API_KEY`, `EXA_API_KEY`, `BREVO_API_KEY` or `RESEND_API_KEY`, `EMAIL_FROM`

Everything except the secrets/DB paths can also be changed live in **Admin → API services** and **Admin → Workspace**. Values saved in Admin are stored encrypted (`FERNET_KEY`) in SQLite and take precedence over env defaults.

```bash
sudo systemctl restart vaidh-backend vaidh-frontend
```

## 4. Domain and HTTPS

Create an **A record** for your domain pointing to the VM's public IP, then:

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your.domain.example
```

Certbot updates the nginx config for TLS and sets up renewal. Invitation links use `PUBLIC_BASE_URL`, so make sure it matches the HTTPS domain.

## 5. Email and Exa setup for the demo

- **Email invitations:** create a free [Brevo](https://www.brevo.com/) account (300 emails/day; verify a sender/domain), or [Resend](https://resend.com/) (3,000 emails/month, 100/day; verify a domain). In **Admin → API services → Email**, choose the provider, paste the API key, set `From email`, set `Public base URL` to `https://<domain>`, and enable. Invitation emails are sent with the single-use link; the link is also shown in the UI and delivery status is recorded in `email_logs`.
- **Exa:** get a key at [dashboard.exa.ai](https://dashboard.exa.ai/), then **Admin → API services → Exa** → save & enable. Research and Information switch to Exa automatically; `/research` shows the active engine and library directory.

## 6. Operations

```bash
sudo systemctl status vaidh-backend vaidh-frontend nginx
sudo journalctl -u vaidh-backend -f
sudo journalctl -u vaidh-frontend -f
curl -s http://127.0.0.1:8000/api/health
```

Backups — SQLite + encrypted storage + secrets:

```bash
sudo systemctl stop vaidh-backend
sudo tar -czf /home/ubuntu/samhita-backup-$(date +%F).tgz -C /opt/samhita/backend data storage
sudo tar -czf /home/ubuntu/samhita-secrets-$(date +%F).tgz /etc/samhita
sudo systemctl start vaidh-backend
```

Keep `/etc/samhita/backend.env`, `/opt/samhita/backend/storage`, and backups private (`chmod 600`). Never commit them.

## Notes

- SQLite WAL is fine for a demo/single-VM install; keep `data/` and `storage/` on a persistent block volume or OCI boot volume backup for production.
- WebSockets are proxied by nginx at `/ws/` with upgrade headers already configured.
- Uploads are capped at 12 MB by nginx and 10 MB by the backend (`MAX_UPLOAD_BYTES`).
