#!/usr/bin/env bash
# =============================================================================
# ProxyGate installer — server IP (HTTP, no SSL)
# -----------------------------------------------------------------------------
# Separate entry point for installing ProxyGate without HTTPS, with sign-in
# through the server IP only. This script is a thin wrapper around the shared
# installer engine (scripts/install.sh) and passes every extra argument
# through unchanged; --no-ssl and --login-mode ip are always enforced.
#
# Usage (from the repository checkout):
#   sudo bash scripts/install-ip.sh
#   sudo bash scripts/install-ip.sh --port 8080 --public-ip 203.0.113.10
#   sudo bash scripts/install-ip.sh --help
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ENGINE="${SCRIPT_DIR}/install.sh"

if [[ ! -f "$ENGINE" ]]; then
  printf 'خطا: فایل install.sh در «%s» پیدا نشد. اسکریپت را از پوشهٔ scripts پروژه اجرا کنید.\n' "$SCRIPT_DIR" >&2
  exit 1
fi

# The fixed flags come last so they always win over conflicting user flags.
exec bash "$ENGINE" "$@" --no-ssl --login-mode ip
