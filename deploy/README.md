# Hosting on the VPS (karticky.DOMENA.cz)

How it fits together:

- **WEDOS** has the domain: a DNS record points the subdomain at the VPS.
- **Forpsi VPS** serves the built app with nginx and HTTPS from Let's Encrypt.
- **GitHub** builds the app on every push to `main` (unit tests, type-check, build) and copies `dist/` to the
  VPS over SSH (`.github/workflows/deploy.yml`).

Replace `karticky.DOMENA.cz` with your real subdomain and `VPS_IP` with the server's address everywhere below.
The commands assume Debian or Ubuntu on the VPS.

## 1. DNS at WEDOS

WEDOS administration → **Domains** → your domain → **DNS records** → **Add record**:

| Name | Type | Data | TTL |
|---|---|---|---|
| `karticky` | `A` | `VPS_IP` (IPv4) | 300 |
| `karticky` | `AAAA` | the VPS IPv6 address – only if it has one | 300 |

Save. It can take a few minutes up to an hour. Check from your PC:

```powershell
Resolve-DnsName karticky.DOMENA.cz
```

## 2. Web server on the VPS

Log in as root (or with sudo):

```bash
apt update && apt install -y nginx certbot python3-certbot-nginx rsync

# A user that may only upload the site
adduser --disabled-password --gecos "" deploy
mkdir -p /var/www/learning-cards
chown deploy:deploy /var/www/learning-cards
```

Copy `deploy/nginx-learning-cards.conf` from this repository to `/etc/nginx/sites-available/learning-cards`,
replace `karticky.DOMENA.cz` in it, then:

```bash
ln -s /etc/nginx/sites-available/learning-cards /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

# HTTPS certificate (renews itself); answer "redirect" when asked
certbot --nginx -d karticky.DOMENA.cz
```

If a firewall is on: `ufw allow 'Nginx Full'`.

## 3. SSH key for GitHub

On your PC, make a key used only for deploying (no passphrase, GitHub has to use it unattended):

```powershell
ssh-keygen -t ed25519 -C "learning-cards deploy" -N '""' -f "$HOME\.ssh\learning_cards_deploy"
```

Put the **public** key (`learning_cards_deploy.pub`) on the VPS:

```bash
mkdir -p /home/deploy/.ssh
nano /home/deploy/.ssh/authorized_keys      # paste the .pub line
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
```

Test it from your PC:

```powershell
ssh -i "$HOME\.ssh\learning_cards_deploy" deploy@VPS_IP "ls /var/www/learning-cards"
```

## 4. Secrets in GitHub

github.com/Sasuss/LearningCards → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | `VPS_IP` (or the subdomain) |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_PATH` | `/var/www/learning-cards` |
| `DEPLOY_SSH_KEY` | the whole **private** key file `learning_cards_deploy` (including the BEGIN/END lines) |
| `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan VPS_IP` (lets GitHub check it's really your server) |
| `DEPLOY_PORT` | only if SSH doesn't run on port 22 |

Use the same address in `DEPLOY_HOST` and in `ssh-keyscan`.

## 5. Deploy

Push to `main`, or open the **Actions** tab → **Deploy** → **Run workflow**. When it's green, open
https://karticky.DOMENA.cz. Installed copies of the app update themselves the next time they're opened.

Each user's decks and videos stay in their own browser; nothing is uploaded to the server.

## Troubleshooting

- **Workflow says "DEPLOY_HOST is not set yet"** – the secrets from step 4 are missing.
- **`Host key verification failed`** – `DEPLOY_KNOWN_HOSTS` is empty or for a different address than `DEPLOY_HOST`.
- **`Permission denied (publickey)`** – the public key isn't in `/home/deploy/.ssh/authorized_keys`, or the
  file permissions are wrong.
- **certbot fails** – the DNS record from step 1 doesn't point at the VPS yet, or port 80 is blocked.
