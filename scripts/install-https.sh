#!/usr/bin/env bash
# =============================================================================
# ProxyGate installer — domain + HTTPS (Caddy / Let's Encrypt)
# -----------------------------------------------------------------------------
# Separate entry point for installing ProxyGate with a domain and HTTPS. The
# panel is served over HTTPS on one public panel port and sign-in is allowed
# only through the domain. This script is a thin wrapper around the shared
# installer engine (scripts/install.sh) and passes every extra argument
# through unchanged; --ssl and --login-mode domain are always enforced.
#
# Usage (from the repository checkout):
#   sudo bash scripts/install-https.sh
#   sudo bash scripts/install-https.sh --port 9443 --domain panel.example.com
#   sudo bash scripts/install-https.sh --help
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ENGINE="${SCRIPT_DIR}/install.sh"

if [[ ! -f "$ENGINE" ]]; then
  printf 'خطا: فایل install.sh در «%s» پیدا نشد. اسکریپت را از پوشهٔ scripts پروژه اجرا کنید.\n' "$SCRIPT_DIR" >&2
  exit 1
fi

# The fixed flags come last so they always win over conflicting user flags.
exec bash "$ENGINE" "$@" --ssl --login-mode domain
