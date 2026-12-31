# ProxyGate

Self-hosted panel for **SOCKS5** and **MTProto** proxy inbounds. Manage users, outbound tunnels, automatic HTTPS, encrypted backups and a Telegram bot from one bilingual (Persian RTL / English) web UI.

| Dashboard | Inbounds | Users |
| --- | --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Inbounds](docs/screenshots/inbounds.png) | ![Users](docs/screenshots/users.png) |

## Features

- **Inbounds**: SOCKS5 and MTProto (via Telemt) containers with a listen port, direct mode or tunnel through an outbound (SOCKS5 / HTTP / Telegram MTProto), per-inbound statistics.
- **Proxy users**: per-inbound users with quota, expiry date, active/disabled state, one-click connection links and QR codes, bulk operations and live traffic accounting.
- **Automatic HTTPS**: Let's Encrypt certificates via Caddy for your domain, with one unified public panel port. When HTTPS is enabled the panel accepts only domain sign-in; IP/loopback `Host` logins are rejected.
- **Panel security**: secret base path, hashed owner/admin passwords (scrypt), CSRF and origin checks, rate-limited login, owner activation code on fresh installs, only `owner` and `admin` roles, events/logs moved into the audit log.
- **First-run activation**: the installer outputs the login link and a one-time temporary activation code. On first sign-in the owner enters the code and chooses their own username and password.
- **Encrypted backups**: scheduled and manual backups encrypted with a server-side key, import/restore, and a pre-restore snapshot. Importing a backup keeps local access/port settings.
- **Telegram bot**: button-driven management, notifications and backup delivery.
- **Themes and languages**: Persian/English UI, server-side persisted theme (accent, background, radius, density, snow effect).
- **Self-update**: `proxygate update` fetches the latest GitHub release, backs up app and state, migrates state, restarts the service and rolls back automatically on failure.

## Requirements

- Linux server: Debian 12+ or Ubuntu 22.04+ (x86_64 or aarch64), root access.
- Node.js >= 22, Caddy, `curl`, `tar` (Node, Caddy and Telemt are installed by the installer when missing).
- For automatic HTTPS: a domain whose A/AAAA record points to the server, with ports 80 and 443 free. Do not run another web server on the panel port.

## Install

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/onlyoneiliya/ProxyGate.git
cd ProxyGate
sudo bash scripts/install.sh
```

The fresh-install wizard asks, in order:

1. **Login method**: domain with automatic HTTPS (Let's Encrypt), or server IP (HTTP).
2. **Panel port** (the single public port for both HTTP and HTTPS).
3. **Domain** (if HTTPS was chosen), **public IP**, and an optional **secret base path** (random if left empty).

At the end the installer prints the login link and a temporary **activation code** (valid for 72 hours by default). Open the link, enter the code, and choose the owner username and password. Only the code hash is stored, and the code stops working after the first successful activation.

Non-interactive examples:

```bash
# activation-code mode (default when no password is provided)
sudo bash scripts/install.sh --port 8080 --base-path /pg-my-secret \
  --public-ip 203.0.113.10 --domain panel.example.com --ssl

# classic mode with an explicit owner password
sudo PROXYGATE_OWNER_PASSWORD='Str0ngPass1' bash scripts/install.sh \
  --port 8080 --base-path /pg-my-secret --public-ip 203.0.113.10 \
  --domain panel.example.com --ssl
```

Other installer options: `--login-mode domain|ip|both`, `--no-ssl`, `--reset`, `--upgrade-telemt`, `--no-firewall`, `--non-interactive`. Run `sudo bash scripts/install.sh --help` for the full list.

If the activation code expires or is lost, generate a new one:

```bash
sudo proxygate activation-code
```

## Update

```bash
sudo proxygate update --check   # only check whether a newer release exists
sudo proxygate update           # install the latest GitHub release
```

`proxygate update` downloads the newest published release, backs up `/opt/proxygate` and the panel state to `/var/backups/proxygate/`, replaces only managed application files, runs the new release's state migration, restarts the `proxygate` service and checks `/api/meta` on the local panel port. If anything fails, application files, state and the service are rolled back automatically. Runtime data, environment files and the Caddy configuration are never overwritten. The last five update backups are kept.

Useful flags: `--version v1.1.0` (specific tag), `--source <tarball-url>`, `--force` (reinstall the same or an older version).

## CLI

| Command | Description |
| --- | --- |
| `proxygate status` | Show the `proxygate` systemd service status |
| `proxygate version` | Show the installed version |
| `sudo proxygate info` | Show port, secret path, login links and owner activation state |
| `sudo proxygate validate` | Check the state file and environment |
| `sudo proxygate activation-code [--ttl-hours N]` | Issue a new temporary owner activation code (1–720 hours) |
| `sudo proxygate update [--check] [--version <tag>] [--source <url>] [--force]` | Self-update from GitHub releases |
| `sudo proxygate restart` | Restart the panel service |

Service logs: `journalctl -u proxygate -f`.

## Data and backups

- Application: `/opt/proxygate`
- State, engines and backup files: `/var/lib/proxygate`
- Environment: `/etc/proxygate/proxygate.env`
- Update backups: `/var/backups/proxygate`
- Caddy site block: managed by `/usr/local/bin/proxygate-ssl`

Backups created in the panel are encrypted with the server's internal backup key. Restoring or importing a backup keeps the local access settings (port, base path, domain, SSL mode, login mode) and local backup key, so backups stay restorable after moving or importing them. A pre-restore snapshot is created automatically before any restore.

## Security notes

- The panel is reachable only under the secret base path; all other paths return a plain `404`.
- With automatic HTTPS enabled, sign-in is allowed only through the configured domain; IP and loopback `Host` login and activation requests are rejected.
- Owner and admin passwords are stored as scrypt hashes. Activation codes are hashed and expire; failed activation and login attempts are rate-limited and audited (see the Audit page).
- The activation code is only required until the owner activates the account. Existing password-based installations and backups remain activated after upgrading.
- Keep `/var/lib/proxygate/state.json` and `/etc/proxygate/proxygate.env` private (mode `0600`), and open only the panel port, inbound ports and (for HTTPS) port 80 in your firewall.

## Project layout

```text
src/            server, auth, state, inbounds, engines, backups, Telegram, updater, CLI
src/static/     dependency-free web UI (app.js, i18n.js, styles.css, fonts)
bin/            proxygate CLI wrapper and proxygate-ssl Caddy helper
scripts/        install.sh
test/           Node test suite (API, engines, settings, activation, updater)
docs/screenshots/  panel screenshots used in this README
```

## License

MIT — see [LICENSE](LICENSE).
