# ProxyGate

Self-hosted panel for **SOCKS5** and **MTProto** proxy inbounds. Manage users, outbound tunnels, HTTPS, encrypted backups and a Telegram bot from one bilingual (Persian RTL / English) web UI.

## Contents

Use these shortcuts to jump straight to any section:

- [Features](#features)
- [Requirements](#requirements)
- [Install](#install)
  - [One-command install](#one-command-install)
  - [Prepare the server](#prepare-the-server)
  - [Install with a domain (HTTPS)](#install-with-a-domain-https)
  - [Install with the server IP](#install-with-the-server-ip)
  - [Interactive mode (asks everything)](#interactive-mode-asks-everything)
  - [Non-interactive options](#non-interactive-options)
  - [Temp code](#temp-code)
- [Update](#update)
- [CLI](#cli)
- [Data and backups](#data-and-backups)
- [Security notes](#security-notes)
- [Project layout](#project-layout)
- [License](#license)

| Dashboard | Inbounds | Users |
| --- | --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Inbounds](docs/screenshots/inbounds.png) | ![Users](docs/screenshots/users.png) |

## Features

- **Inbounds**: SOCKS5 and MTProto (via Telemt) containers with a listen port, direct mode or tunnel through an outbound (SOCKS5 / HTTP / Telegram MTProto), per-inbound statistics.
- **Proxy users**: per-inbound users with quota, expiry date, active/disabled state, one-click connection links and QR codes, bulk operations and live traffic accounting.
- **HTTPS**: Let's Encrypt certificates via Caddy for your domain, with one unified public panel port. When HTTPS is enabled the panel accepts only domain sign-in; IP/loopback `Host` logins are rejected.
- **Panel security**: secret base path, hashed owner/admin passwords (scrypt), CSRF and origin checks, rate-limited login, owner temp code on fresh installs, only `owner` and `admin` roles, events/logs moved into the audit log.
- **First-run temp code**: the installer outputs the login link and a one-time **temp code**. On first sign-in the owner enters the temp code and chooses their own username and password.
- **Encrypted backups**: scheduled and manual backups encrypted with a server-side key, import/restore, and a pre-restore snapshot. Importing a backup keeps local access/port settings.
- **Telegram bot**: button-driven management, notifications and backup delivery.
- **Themes and languages**: Persian/English UI, server-side persisted theme (accent, background, radius, density, snow effect).
- **Self-update**: `proxygate update` fetches the latest GitHub release, backs up app and state, migrates state, restarts the service and rolls back automatically on failure.

## Requirements

- Linux server: Debian 12+ or Ubuntu 22.04+ (x86_64 or aarch64), root access.
- Node.js >= 22, Caddy, `curl`, `tar` (Node, Caddy and Telemt are installed by the installer when missing).
- For HTTPS: a domain whose A/AAAA record points to the server, with ports 80 and 443 free. Do not run another web server on the panel port.

## Install

ProxyGate installs completely with one script; no clone is needed.

### One-command install

Copy this block into the server terminal. It downloads the installer, fetches the latest ProxyGate release from GitHub and installs everything: Node.js 22+, Caddy, the Telemt MTProto engine, the application, the systemd service, the CLI and a temp code for the owner.

```bash
curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh
```

The script asks you in the terminal for the login method (domain with HTTPS or server IP), panel port, domain (when HTTPS), public IP and secret base path.

To skip the first question, append `--ssl` (domain + HTTPS) or `--no-ssl` (server IP) to the same one-liner:

```bash
curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh --ssl
```

```bash
curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh --no-ssl
```

### Prepare the server

Alternatively, clone the repository and run the same installer from the checkout. Run this block once on a fresh server to install Git and fetch the project:

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/onlyoneiliya/ProxyGate.git
cd ProxyGate
```

Every command below is in its own block, so the copy button copies just that command.

### Install with a domain (HTTPS)

```bash
sudo bash scripts/install.sh --ssl
```

`--ssl` presets the login method to **domain with HTTPS** (Let's Encrypt via Caddy, domain-only sign-in) and the wizard still asks you in the terminal for:

1. **Panel port** (the single public port for HTTPS).
2. **Domain** (its A/AAAA record must point to this server; ports 80 and 443 must be open).
3. **Public IP** and an optional **secret base path** (random if left empty).

### Install with the server IP

```bash
sudo bash scripts/install.sh --no-ssl
```

`--no-ssl` presets the login method to **server IP** (plain HTTP, IP-only sign-in) and the wizard still asks you in the terminal for:

1. **Panel port**.
2. **Public IP**.
3. An optional **secret base path** (random if left empty).

### Interactive mode (asks everything)

```bash
sudo bash scripts/install.sh
```

Without `--ssl` or `--no-ssl`, the script first asks which login method you want in the terminal (1: domain with HTTPS, 2: server IP) and then asks for the port, domain/public IP and secret base path.

### Non-interactive options

Each example is in its own copyable block. The HTTPS example with a temp code (the default when no password is given):

```bash
# HTTPS install with a temp code (default when no password is given)
sudo bash scripts/install.sh --non-interactive --ssl --port 9443 \
  --domain panel.example.com --public-ip 203.0.113.10 --base-path /pg-my-secret
```

The IP example with an explicit owner password:

```bash
# IP install with an explicit owner password
sudo PROXYGATE_OWNER_PASSWORD='Str0ngPass1' bash scripts/install.sh --non-interactive --no-ssl \
  --port 8080 --public-ip 203.0.113.10 --base-path /pg-my-secret
```

- `--ssl` forces domain-only login (`--login-mode domain`); `--no-ssl` disables HTTPS (without a domain the login mode defaults to `ip`).
- `--password <value>` (or `PROXYGATE_OWNER_PASSWORD`) sets the owner password directly instead of issuing a temp code.
- `--login-mode domain|ip|both` sets the login mode explicitly (HTTPS always enforces `domain`).
- Other options: `--reset` (rebuild state; wipes inbounds and users), `--upgrade-telemt`, `--telemt-version <ver>`, `--no-firewall`.

Run `sudo bash scripts/install.sh --help` for the full option list.

### Temp code

At the end of a fresh install the summary prints the login link and a **temp code** (valid for 72 hours by default). Open the link, enter the temp code, and choose the owner username and password. Only the code hash is stored, and the temp code stops working after the first successful activation.

If the temp code expires or is lost, generate a new one:

```bash
sudo proxygate temp-code
```

## Update

Check whether a newer release exists:

```bash
sudo proxygate update --check
```

Install the latest GitHub release:

```bash
sudo proxygate update
```

`proxygate update` downloads the newest published release, backs up `/opt/proxygate` and the panel state to `/var/backups/proxygate/`, replaces only managed application files, runs the new release's state migration, restarts the `proxygate` service and checks `/api/meta` on the local panel port. If anything fails, application files, state and the service are rolled back automatically. Runtime data, environment files and the Caddy configuration are never overwritten. The last five update backups are kept.

Useful flags: `--version v1.1.4` (specific tag), `--source <tarball-url>`, `--force` (reinstall the same or an older version). For example, install a specific release:

```bash
sudo proxygate update --version v1.1.4
```

Or reinstall the current release:

```bash
sudo proxygate update --force
```

## CLI

Show the `proxygate` systemd service status:

```bash
proxygate status
```

Show the installed version:

```bash
proxygate version
```

Show port, secret path, login links and owner activation state:

```bash
sudo proxygate info
```

Check the state file and environment:

```bash
sudo proxygate validate
```

Issue a new temp code for the owner (1–720 hours):

```bash
sudo proxygate temp-code --ttl-hours 24
```

Self-update from GitHub releases:

```bash
sudo proxygate update
```

Restart the panel service:

```bash
sudo proxygate restart
```

Follow the service logs:

```bash
journalctl -u proxygate -f
```

## Data and backups

- Application: `/opt/proxygate`
- State, engines and backup files: `/var/lib/proxygate`
- Environment: `/etc/proxygate/proxygate.env`
- Update backups: `/var/backups/proxygate`
- Caddy site block: managed by `/usr/local/bin/proxygate-ssl`

Backups created in the panel are encrypted with the server's internal backup key. Restoring or importing a backup keeps the local access settings (port, base path, domain, SSL mode, login mode) and local backup key, so backups stay restorable after moving or importing them. A pre-restore snapshot is created automatically before any restore.

## Security notes

- The panel is reachable only under the secret base path; all other paths return a plain `404`.
- With HTTPS enabled, sign-in is allowed only through the configured domain; IP and loopback `Host` login and activation requests are rejected.
- Owner and admin passwords are stored as scrypt hashes. Temp codes are hashed and expire; failed activation and login attempts are rate-limited and audited (see the Audit page).
- The temp code is only required until the owner activates the account. Existing password-based installations and backups remain activated after upgrading.
- Keep `/var/lib/proxygate/state.json` and `/etc/proxygate/proxygate.env` private (mode `0600`), and open only the panel port, inbound ports and (for HTTPS) port 80 in your firewall.

## Project layout

```text
src/            server, auth, state, inbounds, engines, backups, Telegram, updater, CLI
src/static/     dependency-free web UI (app.js, i18n.js, styles.css, fonts)
bin/            proxygate CLI wrapper and proxygate-ssl Caddy helper
scripts/        install.sh (single interactive installer for HTTPS or IP setups)
test/           Node test suite (API, engines, settings, activation, updater)
docs/screenshots/  panel screenshots used in this README
```

## License

MIT — see [LICENSE](LICENSE).
