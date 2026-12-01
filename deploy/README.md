# Hosting: karticky.alexanderklimes.cz

How it fits together:

- **WEDOS DNS**: `karticky.alexanderklimes.cz` points at the VPS (81.2.240.49).
- **VPS**: the Caddy container from the Planicek project (`~/planicek`) owns ports 80/443 and also loads every
  `~/sites/*.caddy` file. This site's config is `~/sites/karticky.caddy` (on the server, not in any repo); it serves
  `~/www/karticky` (mounted read-only at `/www/karticky`) with automatic HTTPS. `~/sites/README.md` explains how to
  add more sites.
- **GitHub**: on every push to `main`, `.github/workflows/deploy.yml` runs the unit tests, builds the app and
  uploads `dist/` with rsync.

## Deploy key

GitHub logs in as `deploy` with a key used only for this site. On the VPS its line in
`/home/deploy/.ssh/authorized_keys` starts with

```
command="/usr/bin/rrsync /home/deploy/www/karticky",restrict ssh-ed25519 …
```

so it can only rsync into that folder: no shell, no other files. The private key is
`~\.ssh\learning_cards_deploy` on the PC it was made on.

## GitHub secrets

github.com/Sasuss/LearningCards → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | `81.2.240.49` |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | the whole private key file `learning_cards_deploy` (BEGIN/END lines included) |
| `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan 81.2.240.49` |

`DEPLOY_PATH` and `DEPLOY_PORT` aren't needed (defaults: the restricted folder, port 22). Until `DEPLOY_HOST`
exists the workflow builds but skips the upload.

## Deploying

Push to `main`, or **Actions → Deploy → Run workflow**. Installed copies of the app update themselves the next
time they're opened. Users' decks and videos stay in their own browsers; nothing is uploaded to the server.

## Troubleshooting

- **`Host key verification failed`**: `DEPLOY_KNOWN_HOSTS` is empty or for another address than `DEPLOY_HOST`.
- **`Permission denied (publickey)`**: the key line in `authorized_keys` is missing or `DEPLOY_SSH_KEY` is incomplete.
- **Site shows 404**: the folder is empty; run the workflow.
- **Caddy problems**: `docker logs planicek-caddy-1`. After editing `~/sites/karticky.caddy`, check and load it
  without a restart: `docker exec planicek-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`,
  then the same with `caddy reload`.
- **Which version is live**: https://karticky.alexanderklimes.cz/version.txt shows the commit id.
