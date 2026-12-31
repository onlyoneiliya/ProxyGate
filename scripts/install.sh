#!/usr/bin/env bash
# =============================================================================
# ProxyGate installer for Debian 12+ / Ubuntu 22.04+ (root)
# -----------------------------------------------------------------------------
# Installs Node.js >= 22, Caddy (HTTPS), the Telemt MTProto engine,
# the ProxyGate application, a dedicated "proxygate" system user, the systemd
# service, the management CLI (proxygate), the SSL helper + sudoers rule, and
# optionally applies HTTPS for a domain.
#
# One-command install (no clone needed; the script downloads the latest release):
#   curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh \
#     -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh
#
# Run from a checkout / extracted archive:
#   sudo bash scripts/install.sh
#
# Fresh interactive install flow (everything is asked in the terminal):
#   1) login method: domain with HTTPS, or server IP
#   2) choose the panel port
#   3) domain (when HTTPS was chosen) -> public IP -> secret base path
#   4) after installation the summary prints the login link and a temporary
#      owner temp code; on first sign-in the owner enters the temp code and
#      chooses their own username and password.
#
# The login-method question is skipped when --ssl or --no-ssl is passed (for
# example `sudo bash scripts/install.sh --ssl`); the remaining values are still
# asked interactively unless --non-interactive is used.
#
# Non-interactive examples:
#   # HTTPS install, temp-code mode (default when no password is supplied)
#   sudo bash scripts/install.sh --non-interactive --port 9443 --ssl \
#        --domain panel.example.com --public-ip 203.0.113.10 --base-path /pg-my-secret
#   # IP install with an explicit owner password
#   sudo PROXYGATE_OWNER_PASSWORD='Str0ngPass!' bash scripts/install.sh \
#        --non-interactive --port 8080 --no-ssl --public-ip 203.0.113.10 --base-path /pg-my-secret
# =============================================================================
set -Eeuo pipefail

# ----------------------------------------------------------------- constants
APP_USER="proxygate"
APP_GROUP="proxygate"
APP_DIR="/opt/proxygate"
DATA_DIR="/var/lib/proxygate"
CONF_DIR="/etc/proxygate"
ENV_FILE="${CONF_DIR}/proxygate.env"
SERVICE_NAME="proxygate"
UNIT_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
HELPER_PATH="/usr/local/bin/proxygate-ssl"
CLI_PATH="/usr/local/bin/proxygate"
SUDOERS_FILE="/etc/sudoers.d/proxygate-ssl"
TELEMT_BIN="/usr/local/bin/telemt"
TELEMT_FALLBACK_VERSION="3.5.17"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
BOOTSTRAP_DIR=""

# ------------------------------------------------------------ option defaults
PANEL_PORT="8080"
BASE_PATH=""
DOMAIN=""
PUBLIC_IP=""
SSL_CHOICE=""          # "", "yes", "no"
LOGIN_MODE=""           # "", "domain", "ip", "both"
FLAG_LOGIN_MODE=""
OWNER_PASSWORD="${PROXYGATE_OWNER_PASSWORD:-}"
USE_ACTIVATION="no"
ACTIVATION_CODE=""
NON_INTERACTIVE="no"
RESET_STATE="no"
SKIP_FIREWALL="no"
TELEMT_VERSION="${PROXYGATE_TELEMT_VERSION:-}"
UPGRADE_TELEMT="no"
FLAG_BASE_PATH=""
FLAG_PUBLIC_IP=""
FLAG_DOMAIN=""

# ------------------------------------------------------------------- logging
if [[ -t 1 ]]; then
  C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RED=$'\033[31m'; C_CYAN=$'\033[36m'
else
  C_RESET=""; C_BOLD=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_CYAN=""
fi
info() { printf '%s\n' "${C_CYAN}▸${C_RESET} $*"; }
ok()   { printf '%s\n' "${C_GREEN}✔${C_RESET} $*"; }
warn() { printf '%s\n' "${C_YELLOW}⚠${C_RESET} $*" >&2; }
die()  { printf '%s\n' "${C_RED}✖ خطا:${C_RESET} $*" >&2; exit 1; }

on_error() {
  local code=$? line=$1
  printf '%s\n' "${C_RED}✖ نصب در خط ${line} با کد ${code} متوقف شد.${C_RESET}" >&2
  printf '%s\n' "  برای بررسی: journalctl -u ${SERVICE_NAME} -n 50 --no-pager" >&2
}
trap 'on_error "$LINENO"' ERR

usage() {
  cat <<'EOF'
نصب‌کننده ProxyGate برای Ubuntu 22.04+ و Debian 12+ (فقط لینوکس، با دسترسی root)

استفاده:
  sudo bash scripts/install.sh [گزینه‌ها]

نصب کامل با یک دستور (بدون clone؛ اسکریپت آخرین نسخه را از GitHub می‌گیرد):
  curl -fsSL https://raw.githubusercontent.com/onlyoneiliya/ProxyGate/main/scripts/install.sh -o /tmp/proxygate-install.sh && sudo bash /tmp/proxygate-install.sh [گزینه‌ها]

گزینه‌ها:
  --port <1-65535>          پورت پنل (پیش‌فرض: 8080)
  --base-path <path>        مسیر مخفی پنل، مثلاً /pg-my-secret (پیش‌فرض: تولید تصادفی /pg-xxxxxxxxxxxxxxxx)
  --public-ip <ip>          IP عمومی سرور (پیش‌فرض: تشخیص خودکار از اینترنت)
  --domain <name>           دامنهٔ پنل برای HTTPS، مثلاً panel.example.com
  --ssl                     فعال‌سازی HTTPS با Caddy (نیازمند --domain؛ ورود فقط از طریق دامنه)
  --no-ssl                  غیرفعال‌کردن HTTPS (ورود از طریق IP یا دامنه، بدون HTTPS)
  --login-mode <mode>       روش ورود اولیه: domain، ip یا both (پیش‌فرض: با HTTPS → domain، بدون دامنه → ip، با دامنهٔ بدون SSL → both)
  --password <value>        رمز عبور مدیر اصلی (اختیاری؛ یا متغیر PROXYGATE_OWNER_PASSWORD). اگر مشخص نشود،
                            نصب‌کننده یک کد موقت می‌سازد و مدیر اصلی در اولین ورود نام کاربری و رمز عبور را انتخاب می‌کند.
  --non-interactive         بدون هیچ پرسشی اجرا شود (بدون --password نیز کد موقت ساخته می‌شود)
  --reset                   وضعیت موجود پنل در /var/lib/proxygate پاک و از نو ساخته شود (خطرناک؛ اینباندها و کاربران حذف می‌شوند)
  --telemt-version <ver>    نسخهٔ Telemt برای دانلود (پیش‌فرض: آخرین نسخه از GitHub، در صورت خطا 3.5.17)
  --upgrade-telemt          دانلود و جایگزینی Telemt حتی اگر از قبل نصب شده باشد
  --no-firewall             بدون تغییر در قواعد فایروال ufw
  -h, --help                نمایش همین راهنما

ترتیب پرسش‌ها در نصب تازه:
  ۱) روش ورود: دامنه با HTTPS یا IP سرور
  ۲) پورت پنل
  ۳) دامنه (در صورت انتخاب HTTPS)، IP عمومی و مسیر مخفی پنل
(اگر --ssl یا --no-ssl بدهید، پرسش روش ورود حذف می‌شود و بقیهٔ مقادیر همچنان در ترمینال پرسیده می‌شوند.)
پس از نصب، لینک ورود و «کد موقت» نمایش داده می‌شود؛ در اولین ورود،
کد را وارد کنید و نام کاربری و رمز عبور مدیر اصلی را خودتان انتخاب کنید.
ساخت کد جدید: sudo proxygate temp-code
EOF
}

# ------------------------------------------------------------ argument parser
need_value() {
  [[ $# -ge 2 && -n "$2" ]] || die "گزینهٔ $1 به یک مقدار نیاز دارد."
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port) need_value "$@"; PANEL_PORT="$2"; shift 2 ;;
      --port=*) PANEL_PORT="${1#*=}"; shift ;;
      --base-path) need_value "$@"; BASE_PATH="$2"; FLAG_BASE_PATH="yes"; shift 2 ;;
      --base-path=*) BASE_PATH="${1#*=}"; FLAG_BASE_PATH="yes"; shift ;;
      --public-ip) need_value "$@"; PUBLIC_IP="$2"; FLAG_PUBLIC_IP="yes"; shift 2 ;;
      --public-ip=*) PUBLIC_IP="${1#*=}"; FLAG_PUBLIC_IP="yes"; shift ;;
      --domain) need_value "$@"; DOMAIN="$2"; FLAG_DOMAIN="yes"; shift 2 ;;
      --domain=*) DOMAIN="${1#*=}"; FLAG_DOMAIN="yes"; shift ;;
      --login-mode) need_value "$@"; LOGIN_MODE="$2"; FLAG_LOGIN_MODE="yes"; shift 2 ;;
      --login-mode=*) LOGIN_MODE="${1#*=}"; FLAG_LOGIN_MODE="yes"; shift ;;
      --password) need_value "$@"; OWNER_PASSWORD="$2"; shift 2 ;;
      --password=*) OWNER_PASSWORD="${1#*=}"; shift ;;
      --ssl) SSL_CHOICE="yes"; shift ;;
      --no-ssl) SSL_CHOICE="no"; shift ;;
      --non-interactive) NON_INTERACTIVE="yes"; shift ;;
      --reset) RESET_STATE="yes"; shift ;;
      --telemt-version) need_value "$@"; TELEMT_VERSION="$2"; shift 2 ;;
      --telemt-version=*) TELEMT_VERSION="${1#*=}"; shift ;;
      --upgrade-telemt) UPGRADE_TELEMT="yes"; shift ;;
      --no-firewall) SKIP_FIREWALL="yes"; shift ;;
      -h|--help) usage; exit 0 ;;
      *) die "گزینهٔ ناشناخته: $1 (برای راهنما: --help)" ;;
    esac
  done
}

# --------------------------------------------------------------- validations
trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

valid_port() {
  local p="$1"
  [[ "$p" =~ ^[0-9]{1,5}$ ]] || return 1
  local n=$((10#$p))
  (( n >= 1 && n <= 65535 ))
}

valid_domain() {
  local d
  d="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  [[ -n "$d" && ${#d} -le 253 ]] || return 1
  [[ "$d" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+(xn--[a-z0-9-]{2,59}|[a-z]{2,63})$ ]]
}

valid_base_path() {
  local p="$1" lower
  [[ "$p" =~ ^/[A-Za-z0-9._~/-]{2,80}$ ]] || return 1
  [[ "$p" != *"//"* && "$p" != *"/../"* && "$p" != *"/./"* && "$p" != */.. ]] || return 1
  lower="$(printf '%s' "$p" | tr '[:upper:]' '[:lower:]')"
  case "$lower" in
    /api|/assets|/assets/app.js|/assets/styles.css|/health|/favicon.ico) return 1 ;;
  esac
  return 0
}

valid_ipv4() {
  local ip="$1" octet
  [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  local IFS=.
  for octet in $ip; do
    # Reject leading zeros (010) and out-of-range octets.
    [[ "$octet" =~ ^(0|[1-9][0-9]{0,2})$ ]] || return 1
    (( 10#$octet <= 255 )) || return 1
  done
  return 0
}

valid_ipv6() {
  local ip="$1" part groups=0
  [[ "$ip" == *:* && "$ip" =~ ^[0-9A-Fa-f:]+$ ]] || return 1
  [[ "$ip" == *:*:* ]] || return 1
  [[ "$ip" != *:::* ]] || return 1
  # "::" may appear at most once.
  [[ "${ip#*::}" != *::* ]] || return 1
  local IFS=:
  for part in $ip; do
    [[ -z "$part" ]] && continue
    [[ ${#part} -le 4 ]] || return 1
    groups=$((groups + 1))
  done
  if [[ "$ip" == *::* ]]; then
    (( groups <= 7 )) || return 1
  else
    (( groups == 8 )) || return 1
  fi
  return 0
}

valid_ip() {
  valid_ipv4 "$1" || valid_ipv6 "$1"
}

valid_password() {
  local pw="$1"
  [[ ${#pw} -ge 8 && ${#pw} -le 256 ]] || return 1
  # At least one letter and one digit, matching the guidance shown in the panel.
  [[ "$pw" =~ [A-Za-z] && "$pw" =~ [0-9] ]]
}

# ------------------------------------------------------------- system checks
require_root() {
  [[ "${EUID:-$(id -u)}" -eq 0 ]] || die "این اسکریپت باید با دسترسی root اجرا شود (مثلاً: sudo bash /tmp/proxygate-install.sh)."
}

require_source() {
  # The panel user must not be able to modify the installer source or helper.
  [[ -f "${SRC_DIR}/src/cli.js" && -f "${SRC_DIR}/package.json" ]] || die "فایل‌های برنامه در «${SRC_DIR}» پیدا نشد. اسکریپت را از پوشهٔ پروژه اجرا کنید یا از دستور نصب یک‌خطی استفاده کنید."
  [[ -f "${SRC_DIR}/bin/proxygate-ssl" ]] || die "فایل «bin/proxygate-ssl» پیدا نشد."
  [[ -f "${SRC_DIR}/bin/proxygate" ]] || die "فایل «bin/proxygate» پیدا نشد."
}

check_os() {
  [[ -r /etc/os-release ]] || die "فایل /etc/os-release پیدا نشد؛ این نصب‌کننده فقط برای Debian و Ubuntu است."
  # shellcheck disable=SC1091
  . /etc/os-release
  local id="${ID:-}" like="${ID_LIKE:-}" ver="${VERSION_ID:-0}"
  case " ${id} ${like} " in
    *" debian "*|*" ubuntu "*) ;;
    *) die "این توزیع (${PRETTY_NAME:-$id}) پشتیبانی نمی‌شود. Ubuntu 22.04+ یا Debian 12+ لازم است." ;;
  esac
  OS_FAMILY="$id"
  local major="${ver%%.*}"
  if [[ "$id" == "ubuntu" && "$major" =~ ^[0-9]+$ && "$major" -lt 22 ]]; then
    warn "نسخهٔ Ubuntu شما (${ver}) قدیمی‌تر از 22.04 است؛ نصب ممکن است با مشکل روبه‌رو شود."
  elif [[ "$id" == "debian" && "$major" =~ ^[0-9]+$ && "$major" -lt 12 ]]; then
    warn "نسخهٔ Debian شما (${ver}) قدیمی‌تر از 12 است؛ نصب ممکن است با مشکل روبه‌رو شود."
  fi
  case "$(uname -m)" in
    x86_64|amd64) ARCH="x86_64" ;;
    aarch64|arm64) ARCH="aarch64" ;;
    *) die "معماری $(uname -m) پشتیبانی نمی‌شود (فقط x86_64 و aarch64)." ;;
  esac
}

# ------------------------------------------------------- source bootstrapping
cleanup_bootstrap() {
  if [[ -n "${BOOTSTRAP_DIR:-}" && -d "$BOOTSTRAP_DIR" ]]; then
    rm -rf "$BOOTSTRAP_DIR" || true
  fi
}

# When this script is run on its own (for example downloaded with curl), the
# application files are not next to it. Download the latest published release
# tarball (or PROXYGATE_VERSION=<tag>) into a temporary directory and use it as
# the source tree. Running from a checkout skips this step.
bootstrap_source() {
  if [[ -f "${SRC_DIR}/src/cli.js" && -f "${SRC_DIR}/package.json" && -f "${SRC_DIR}/bin/proxygate" ]]; then
    return 0
  fi

  export DEBIAN_FRONTEND=noninteractive
  if ! command -v curl >/dev/null 2>&1 || ! command -v tar >/dev/null 2>&1; then
    info "نصب ابزارهای پایه برای دریافت بسته (curl، tar)..."
    apt-get update -qq >/dev/null
    apt_install curl ca-certificates tar || die "نصب curl و tar ناموفق بود."
  fi

  local api="https://api.github.com/repos/onlyoneiliya/ProxyGate"
  local ref="${PROXYGATE_VERSION:-latest}"
  local url=""
  if [[ "$ref" == "latest" ]]; then
    url="$(curl -fsSL --connect-timeout 15 --max-time 40 "${api}/releases/latest" 2>/dev/null | sed -n 's/.*"tarball_url":[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 || true)"
    if [[ -z "$url" ]]; then
      url="${api}/tarball/main"
    fi
  else
    url="${api}/tarball/${ref}"
  fi

  info "دریافت آخرین نسخهٔ ProxyGate از GitHub..."
  BOOTSTRAP_DIR="$(mktemp -d /tmp/proxygate-src.XXXXXX)" || die "ساخت پوشهٔ موقت ناموفق بود."
  trap cleanup_bootstrap EXIT
  if ! curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 "$url" -o "${BOOTSTRAP_DIR}/src.tar.gz"; then
    die "دانلود بستهٔ ProxyGate ناموفق بود. اتصال اینترنت سرور را بررسی کنید."
  fi
  if ! tar -xzf "${BOOTSTRAP_DIR}/src.tar.gz" -C "$BOOTSTRAP_DIR"; then
    die "استخراج بستهٔ ProxyGate ناموفق بود."
  fi
  local manifest
  manifest="$(find "$BOOTSTRAP_DIR" -maxdepth 2 -type f -name package.json | head -n 1 || true)"
  if [[ -z "$manifest" ]]; then
    die "فایل package.json در بستهٔ دانلودشده پیدا نشد."
  fi
  SRC_DIR="$(dirname "$manifest")"
  if [[ ! -f "${SRC_DIR}/src/cli.js" || ! -f "${SRC_DIR}/bin/proxygate" || ! -f "${SRC_DIR}/bin/proxygate-ssl" ]]; then
    die "ساختار بستهٔ دانلودشدهٔ ProxyGate کامل نیست."
  fi
  ok "بستهٔ ProxyGate دریافت شد (${SRC_DIR##*/})."
}

# ------------------------------------------------------------- prompt helpers
is_interactive() {
  [[ "$NON_INTERACTIVE" != "yes" && -t 0 ]]
}

detect_public_ip() {
  local url ip
  for url in "https://api.ipify.org" "https://ipv4.icanhazip.com" "https://ifconfig.me/ip"; do
    ip="$(curl -4 -fsS --max-time 6 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ -n "$ip" ]] && valid_ip "$ip" && [[ "$ip" != *:* ]]; then
      printf '%s' "$ip"
      return 0
    fi
  done
  return 1
}

collect_settings() {
  local detected_ip="" answer default_ip=""
  if detected_ip="$(detect_public_ip)"; then :; else detected_ip=""; fi

  if is_interactive; then
    printf '\n%s\n\n' "${C_BOLD}پیکربندی ProxyGate${C_RESET}"

    # --- 1) login method: domain with HTTPS, or server IP ----------------
    # Asked first so the rest of the wizard follows the selected access path.
    # --ssl / --no-ssl (or an explicit --login-mode) skip this question.
    if [[ -z "$SSL_CHOICE" && -z "${FLAG_LOGIN_MODE:-}" ]]; then
      while true; do
        answer=""
        printf '%s\n' "روش ورود به پنل را انتخاب کنید:"
        printf '%s\n' "  1) دامنه با HTTPS (Let's Encrypt) — ورود فقط از طریق دامنه"
        printf '%s\n' "  2) IP سرور (HTTP) — ورود فقط از طریق IP"
        read -r -p "انتخاب شما [1]: " answer || true
        answer="$(trim "$answer")"
        case "${answer:-1}" in
          1|y|Y|yes|YES|Yes|بله|آره|بلی|https|HTTPS) SSL_CHOICE="yes"; break ;;
          2|n|N|no|NO|No|خیر|نه|ip|IP) SSL_CHOICE="no"; break ;;
          *) warn "لطفاً ۱ (ورود با HTTPS و دامنه) یا ۲ (ورود با IP) را وارد کنید." ;;
        esac
      done
    elif [[ -n "${FLAG_LOGIN_MODE:-}" && -z "$SSL_CHOICE" ]]; then
      # Explicit --login-mode without --ssl/--no-ssl: HTTPS only when the
      # requested mode is domain-only.
      if [[ "$LOGIN_MODE" == "domain" ]]; then SSL_CHOICE="yes"; else SSL_CHOICE="no"; fi
    fi

    # --- 2) panel port ----------------------------------------------------
    while true; do
      answer=""
      read -r -p "پورت پنل (برای ورود به پنل وب) [${PANEL_PORT}]: " answer || true
      [[ -n "$answer" ]] && PANEL_PORT="$answer"
      if valid_port "$PANEL_PORT"; then break; fi
      warn "پورت باید عددی بین ۱ تا ۶۵۵۳۵ باشد."
      PANEL_PORT="8080"
    done

    # --- 3) domain (only needed when HTTPS is requested) --------
    if [[ "$SSL_CHOICE" == "yes" ]]; then
      printf '%s\n' "  برای دریافت گواهی، دامنه باید رکورد A/AAAA به IP این سرور داشته باشد و پورت‌های 80 و 443 باز باشند."
      while true; do
        answer=""
        if [[ -n "$DOMAIN" ]]; then
          read -r -p "دامنهٔ پنل برای HTTPS (Enter = حفظ «${DOMAIN}»): " answer || true
        else
          read -r -p "دامنهٔ پنل برای HTTPS (مثلاً panel.example.com): " answer || true
        fi
        answer="$(trim "$answer")"
        if [[ -z "$answer" ]]; then answer="$DOMAIN"; fi
        if [[ -n "$answer" ]] && valid_domain "$answer"; then
          DOMAIN="$(printf '%s' "$answer" | tr '[:upper:]' '[:lower:]')"
          break
        fi
        warn "برای دریافت SSL، نام کامل دامنه لازم است (مثلاً panel.example.com؛ بدون https:// و بدون مسیر)."
      done
    fi

    # --- 4) public IP -----------------------------------------------------
    default_ip="${PUBLIC_IP:-$detected_ip}"
    while true; do
      answer=""
      if [[ -n "$default_ip" ]]; then
        read -r -p "آی‌پی عمومی سرور (برای لینک ورود و اینباندها) [${default_ip}]: " answer || true
      else
        read -r -p "آی‌پی عمومی سرور (برای لینک ورود و اینباندها): " answer || true
      fi
      answer="$(trim "$answer")"
      [[ -n "$answer" ]] || answer="$default_ip"
      if [[ -z "$answer" ]]; then
        PUBLIC_IP=""
        warn "آی‌پی عمومی خالی ماند؛ بعداً می‌توانید آن را از بخش «دسترسی و دامنه» وارد کنید."
        break
      fi
      if valid_ip "$answer"; then
        PUBLIC_IP="$answer"
        break
      fi
      warn "آی‌پی معتبر نیست؛ یک IPv4 یا IPv6 معتبر وارد کنید."
      default_ip=""
    done

    # --- 5) secret base path ----------------------------------------------
    # Command-line values act as defaults: pressing Enter keeps them.
    while true; do
      answer=""
      if [[ -n "$BASE_PATH" ]]; then
        read -r -p "مسیر مخفی پنل (Enter = حفظ «${BASE_PATH}»): " answer || true
      else
        read -r -p "مسیر مخفی پنل (خالی = تولید تصادفی مثل /pg-xxxxxxxxxxxxxxxx): " answer || true
      fi
      answer="$(trim "$answer")"
      if [[ -z "$answer" ]]; then
        break
      fi
      if [[ "$answer" == "-" ]]; then
        BASE_PATH=""
        break
      fi
      [[ "$answer" == /* ]] || answer="/${answer}"
      answer="${answer%/}"
      if valid_base_path "$answer"; then
        BASE_PATH="$answer"
        break
      fi
      warn "مسیر باید با «/» شروع شود و فقط حروف انگلیسی، عدد، خط تیره، زیرخط، نقطه و اسلش داشته باشد (۲ تا ۸۰ کاراکتر)."
    done
  fi

  # ---- non-interactive fallbacks ----------------------------------------
  if [[ -z "$PANEL_PORT" ]]; then PANEL_PORT="8080"; fi
  valid_port "$PANEL_PORT" || die "پورت پنل «${PANEL_PORT}» معتبر نیست (۱ تا ۶۵۵۳۵)."
  PANEL_PORT=$((10#$PANEL_PORT))

  if [[ -n "$BASE_PATH" ]]; then
    BASE_PATH="$(trim "$BASE_PATH")"
    [[ "$BASE_PATH" == /* ]] || BASE_PATH="/${BASE_PATH}"
    BASE_PATH="${BASE_PATH%/}"
    valid_base_path "$BASE_PATH" || die "مسیر مخفی پنل «${BASE_PATH}» معتبر نیست (فقط حروف انگلیسی، عدد، خط تیره، زیرخط، نقطه و اسلش؛ ۲ تا ۸۰ کاراکتر)."
  fi

  if [[ -z "$PUBLIC_IP" && -n "$detected_ip" ]]; then PUBLIC_IP="$detected_ip"; fi
  if [[ -n "$PUBLIC_IP" ]]; then
    PUBLIC_IP="$(trim "$PUBLIC_IP")"
    valid_ip "$PUBLIC_IP" || die "آی‌پی عمومی «${PUBLIC_IP}» معتبر نیست."
  fi

  if [[ -n "$DOMAIN" ]]; then
    DOMAIN="$(trim "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
    valid_domain "$DOMAIN" || die "دامنهٔ «${DOMAIN}» معتبر نیست (نمونهٔ درست: panel.example.com)."
  fi
  if [[ "$SSL_CHOICE" == "yes" && -z "$DOMAIN" ]]; then
    die "برای فعال‌سازی HTTPS باید دامنه (--domain) وارد کنید؛ برای IP گواهی صادر نمی‌شود."
  fi
  if [[ "$SSL_CHOICE" == "yes" ]]; then SSL_ENABLED="yes"; else SSL_ENABLED="no"; fi

  # ---- initial login method ----------------------------------------------
  # HTTPS forces domain-only sign-in. Without HTTPS the installer defaults to
  # IP-only when no domain is configured, "both" when a domain was supplied for
  # links (legacy --domain without --ssl), and always honours --login-mode.
  if [[ -n "${FLAG_LOGIN_MODE:-}" ]]; then
    LOGIN_MODE="$(printf '%s' "$LOGIN_MODE" | tr '[:upper:]' '[:lower:]')"
    case "$LOGIN_MODE" in
      both|domain|ip) ;;
      *) die "روش ورود «${LOGIN_MODE}» معتبر نیست (domain، ip یا both)." ;;
    esac
  elif [[ "$SSL_ENABLED" == "yes" ]]; then
    LOGIN_MODE="domain"
  elif [[ -n "$DOMAIN" ]]; then
    LOGIN_MODE="both"
  else
    LOGIN_MODE="ip"
  fi
  if [[ "$SSL_ENABLED" == "yes" ]]; then LOGIN_MODE="domain"; fi
  if [[ "$LOGIN_MODE" == "domain" && -z "$DOMAIN" ]]; then
    die "برای ورود فقط با دامنه باید دامنه (--domain) وارد کنید."
  fi
  if [[ "$LOGIN_MODE" == "ip" && -z "$PUBLIC_IP" ]]; then
    if [[ -n "${FLAG_LOGIN_MODE:-}" ]]; then
      die "برای ورود فقط با IP باید آی‌پی عمومی (--public-ip) مشخص باشد؛ تشخیص خودکار آی‌پی ناموفق بود."
    fi
    warn "چون آی‌پی عمومی ثبت نشده، روش ورود فعلاً «هر دو» در نظر گرفته می‌شود؛ بعداً از بخش «دسترسی و دامنه» آن را تنظیم کنید."
    LOGIN_MODE="both"
  fi

  # ---- owner credentials: temp code (default) or explicit password --
  # A fresh install normally creates a temp code; the owner
  # chooses their username and password on first sign-in. Supplying --password
  # or PROXYGATE_OWNER_PASSWORD keeps the classic password mode.
  if [[ -n "$OWNER_PASSWORD" ]]; then
    if ! valid_password "$OWNER_PASSWORD"; then
      die "رمز عبور باید حداقل ۸ کاراکتر و شامل حداقل یک حرف و یک عدد باشد."
    fi
    USE_ACTIVATION="no"
  else
    USE_ACTIVATION="yes"
  fi
}

# -------------------------------------------------------- package management
apt_install() {
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null
}

install_prereqs() {
  info "به‌روزرسانی فهرست بسته‌ها و نصب پیش‌نیازهای پایه..."
  apt-get update -qq >/dev/null
  apt_install curl ca-certificates gnupg coreutils tar findutils sudo iproute2
}

node_major() {
  node -p 'process.versions.node.split(".")[0]' 2>/dev/null || printf '0'
}

install_node() {
  local major="0"
  if command -v node >/dev/null 2>&1; then major="$(node_major)"; fi
  if [[ "$major" =~ ^[0-9]+$ ]] && (( major >= 22 )); then
    ok "Node.js $(node --version) موجود است."
    NODE_BIN="$(command -v node)"
    return 0
  fi
  info "نصب Node.js 22 از NodeSource..."
  local setup
  setup="$(mktemp /tmp/proxygate-nodesource-setup.XXXXXX.sh)" || die "ساخت فایل موقت برای اسکریپت NodeSource ناموفق بود."
  if ! curl -fsSL --retry 3 --connect-timeout 20 "https://deb.nodesource.com/setup_22.x" -o "$setup"; then
    rm -f "$setup"
    die "دریافت اسکریپت NodeSource ناموفق بود. اتصال اینترنت سرور را بررسی کنید."
  fi
  if ! bash "$setup" >/dev/null; then
    rm -f "$setup"
    die "اجرای اسکریپت NodeSource ناموفق بود."
  fi
  rm -f "$setup"
  apt_install nodejs || die "نصب Node.js ناموفق بود."
  major="$(node_major)"
  if ! [[ "$major" =~ ^[0-9]+$ ]] || (( major < 22 )); then
    die "نسخهٔ Node.js نصب‌شده ($(node --version 2>/dev/null || echo نامشخص)) کمتر از ۲۲ است."
  fi
  NODE_BIN="$(command -v node)"
  ok "Node.js $(node --version) نصب شد."
}

caddy_installed() {
  command -v caddy >/dev/null 2>&1
}

install_caddy() {
  if caddy_installed; then
    ok "Caddy $(caddy version 2>/dev/null | head -n 1) موجود است."
    CADDY_OK="yes"
    return 0
  fi
  info "نصب Caddy از مخزن رسمی..."
  apt_install debian-keyring debian-archive-keyring apt-transport-https curl gnupg || true
  if ! curl -1sLf --retry 3 --connect-timeout 20 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg 2>/dev/null; then
    warn "دریافت کلید امضای مخزن Caddy ناموفق بود."
    CADDY_OK="no"; return 1
  fi
  if ! curl -1sLf --retry 3 --connect-timeout 20 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      -o /etc/apt/sources.list.d/caddy-stable.list; then
    warn "دریافت فهرست مخزن Caddy ناموفق بود."
    CADDY_OK="no"; return 1
  fi
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  if ! apt-get update -qq >/dev/null 2>&1 || ! apt_install caddy; then
    warn "نصب بستهٔ Caddy ناموفق بود."
    CADDY_OK="no"; return 1
  fi
  systemctl enable --now caddy >/dev/null 2>&1 || true
  if caddy_installed; then
    CADDY_OK="yes"
    ok "Caddy $(caddy version 2>/dev/null | head -n 1) نصب شد."
    return 0
  fi
  CADDY_OK="no"
  return 1
}

install_telemt() {
  TELEMT_OK="no"
  if [[ "$UPGRADE_TELEMT" != "yes" && -x "$TELEMT_BIN" ]]; then
    ok "موتور Telemt از قبل در ${TELEMT_BIN} نصب است."
    TELEMT_OK="yes"
    return 0
  fi
  local asset=""
  case "$ARCH" in
    x86_64) asset="telemt-x86_64-linux-musl.tar.gz" ;;
    aarch64) asset="telemt-aarch64-linux-musl.tar.gz" ;;
    *) warn "معماری ${ARCH} برای Telemt پشتیبانی نمی‌شود."; return 1 ;;
  esac

  local version="$TELEMT_VERSION" latest="" tmpdir="" base_url="" found=""
  if [[ -z "$version" ]]; then
    latest="$(curl -fsSL --max-time 15 https://api.github.com/repos/telemt/telemt/releases/latest 2>/dev/null \
      | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 || true)"
    version="${latest:-$TELEMT_FALLBACK_VERSION}"
  fi
  base_url="https://github.com/telemt/telemt/releases/download/${version}"
  tmpdir="$(mktemp -d)"

  info "دانلود Telemt ${version} (${asset})..."
  if ! curl -fsSL --retry 3 --connect-timeout 20 --max-time 180 -o "${tmpdir}/${asset}" "${base_url}/${asset}"; then
    rm -rf "$tmpdir"
    warn "دانلود Telemt ناموفق بود. اینباندهای MTProto تا نصب دستی ${TELEMT_BIN} کار نمی‌کنند."
    return 1
  fi
  if curl -fsSL --retry 2 --connect-timeout 20 --max-time 60 -o "${tmpdir}/${asset}.sha256" "${base_url}/${asset}.sha256" 2>/dev/null; then
    if ! (cd "$tmpdir" && sha256sum -c "${asset}.sha256" >/dev/null 2>&1); then
      rm -rf "$tmpdir"
      warn "بررسی checksum فایل Telemt ناموفق بود؛ فایل دانلودشده پذیرفته نشد."
      return 1
    fi
  else
    warn "فایل checksum در دسترس نبود؛ یکپارچگی فایل Telemt بررسی نشد."
  fi
  if ! tar -xzf "${tmpdir}/${asset}" -C "$tmpdir" 2>/dev/null; then
    rm -rf "$tmpdir"
    warn "استخراج آرشیو Telemt ناموفق بود."
    return 1
  fi
  found="$(find "$tmpdir" -maxdepth 3 -type f -name telemt -print -quit 2>/dev/null || true)"
  if [[ -z "$found" ]]; then
    rm -rf "$tmpdir"
    warn "فایل اجرایی telemt داخل آرشیو پیدا نشد."
    return 1
  fi
  if ! install -o root -g root -m 0755 "$found" "$TELEMT_BIN"; then
    rm -rf "$tmpdir"
    warn "نصب فایل اجرایی Telemt در ${TELEMT_BIN} ناموفق بود."
    return 1
  fi
  rm -rf "$tmpdir"
  TELEMT_OK="yes"
  TELEMT_INSTALLED_VERSION="$version"
  ok "Telemt ${version} در ${TELEMT_BIN} نصب شد."
}

# ------------------------------------------------------------ app deployment
ensure_user_and_dirs() {
  if ! getent group "$APP_GROUP" >/dev/null 2>&1; then
    groupadd --system "$APP_GROUP"
  fi
  if ! id -u "$APP_USER" >/dev/null 2>&1; then
    useradd --system --gid "$APP_GROUP" --home-dir "$DATA_DIR" --no-create-home --shell /usr/sbin/nologin "$APP_USER"
    ok "کاربر سیستمی ${APP_USER} ساخته شد."
  fi
  install -d -o root -g root -m 0755 "$APP_DIR"
  install -d -o "$APP_USER" -g "$APP_GROUP" -m 0700 "$DATA_DIR"
  install -d -o root -g root -m 0700 "$CONF_DIR"
}

copy_app() {
  local src_real dest_real
  src_real="$(cd -- "$SRC_DIR" && pwd -P)"
  dest_real="$(cd -- "$APP_DIR" && pwd -P)"
  if [[ "$src_real" == "$dest_real" ]]; then
    info "برنامه از قبل در ${APP_DIR} قرار دارد؛ از همان نسخه استفاده می‌شود."
  else
    info "کپی برنامه به ${APP_DIR}..."
    rm -rf "${APP_DIR}/src" "${APP_DIR}/bin" "${APP_DIR}/scripts" "${APP_DIR}/docs" "${APP_DIR}/test" "${APP_DIR}/data"
    cp -a "${SRC_DIR}/src" "${APP_DIR}/src"
    cp -a "${SRC_DIR}/bin" "${APP_DIR}/bin"
    if [[ -d "${SRC_DIR}/scripts" ]]; then cp -a "${SRC_DIR}/scripts" "${APP_DIR}/scripts"; fi
    if [[ -d "${SRC_DIR}/docs" ]]; then cp -a "${SRC_DIR}/docs" "${APP_DIR}/docs"; fi
    cp -a "${SRC_DIR}/package.json" "${APP_DIR}/package.json"
    if [[ -f "${SRC_DIR}/README.md" ]]; then cp -a "${SRC_DIR}/README.md" "${APP_DIR}/README.md"; fi
    if [[ -f "${SRC_DIR}/LICENSE" ]]; then cp -a "${SRC_DIR}/LICENSE" "${APP_DIR}/LICENSE"; fi
  fi
  chown -R root:root "$APP_DIR"
  chmod -R u=rwX,go=rX "$APP_DIR"
  chmod 0755 "${APP_DIR}/bin/proxygate-ssl" "${APP_DIR}/bin/proxygate" 2>/dev/null || true
  chmod 0755 "${APP_DIR}/scripts/"*.sh 2>/dev/null || true
  ok "فایل‌های برنامه در ${APP_DIR} آماده است."
}

install_helper_and_sudoers() {
  install -o root -g root -m 0755 "${SRC_DIR}/bin/proxygate-ssl" "$HELPER_PATH"
  install -o root -g root -m 0755 "${SRC_DIR}/bin/proxygate" "$CLI_PATH"
  local tmp_sudo
  tmp_sudo="$(mktemp)"
  cat > "$tmp_sudo" <<EOF
# Managed by ProxyGate installer.
# Lets the unprivileged "${APP_USER}" service run ONLY the SSL helper as root without a password.
# The helper validates its arguments and only rewrites Caddy's Caddyfile.
${APP_USER} ALL=(root) NOPASSWD: ${HELPER_PATH}
EOF
  if visudo -cf "$tmp_sudo" >/dev/null 2>&1; then
    install -o root -g root -m 0440 "$tmp_sudo" "$SUDOERS_FILE"
  else
    rm -f "$tmp_sudo"
    die "قاعدهٔ sudoers معتبر نبود؛ فایل ${SUDOERS_FILE} نوشته نشد."
  fi
  rm -f "$tmp_sudo"
  ok "ابزار SSL، فرمان proxygate و قاعدهٔ sudoers نصب شد."
}

write_env_file() {
  local port="$1"
  cat > "$ENV_FILE" <<EOF
# ProxyGate runtime environment — generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)
PROXYGATE_DATA_DIR=${DATA_DIR}
PROXYGATE_HOST=0.0.0.0
PROXYGATE_PORT=${port}
PROXYGATE_TELEMT_BIN=${TELEMT_BIN}
PROXYGATE_SSL_HELPER=${HELPER_PATH}
EOF
  chown root:root "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
}

state_file() { printf '%s/state.json' "$DATA_DIR"; }

# Reads a dotted path from state.json, e.g. state_get "settings.basePath".
state_get() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    try {
      const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const v = String(process.argv[2]).split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), s);
      if (v !== undefined && v !== null) process.stdout.write(String(v));
    } catch (e) { process.exit(0); }
  ' "$(state_file)" "$1" 2>/dev/null || true
}

run_as_app() {
  runuser -u "$APP_USER" -- env PROXYGATE_DATA_DIR="$DATA_DIR" PROXYGATE_PORT="$1" "${@:2}"
}

# Migrates state.json with the same ensureStateShape() the panel uses, so the
# unified public panel port, the internal loopback port and the domain-only
# login rule for HTTPS are always in place before the helper runs.
# Prints the effective internal loopback port.
migrate_state() {
  local out
  out="$(run_as_app "$PANEL_PORT" "$NODE_BIN" -e '
    const path = require("path");
    const f = process.argv[1];
    const appDir = process.argv[2];
    const { Store } = require(path.join(appDir, "src", "state.js"));
    const store = new Store(path.dirname(f), f);
    const state = store.load();
    if (!state) process.exit(0);
    store.save();
    const s = state.settings;
    const inboundPorts = new Set((state.inbounds || []).map((i) => Number(i && i.port)));
    const bad = (p) => p === 80 || p === 443 || p === Number(s.panelPort) || inboundPorts.has(p);
    let internal = Number(s.internalPanelPort);
    if (!Number.isInteger(internal) || internal < 1 || internal > 65535 || bad(internal)) {
      internal = 18080;
      while (bad(internal) && internal < 18180) internal += 1;
      s.internalPanelPort = internal;
      store.save();
    }
    process.stdout.write(String(internal));
  ' "$(state_file)" "${APP_DIR}" 2>/dev/null || true)"
  printf '%s' "$out"
}

# Records that the SSL helper applied Caddy's configuration: the panel now
# listens on the internal loopback port and only allows domain sign-in.
mark_ssl_applied() {
  local internal_port="$1"
  run_as_app "$PANEL_PORT" "$NODE_BIN" -e '
    const fs = require("fs");
    const f = process.argv[1];
    const internal = Number(process.argv[2]) || 18080;
    try {
      const s = JSON.parse(fs.readFileSync(f, "utf8"));
      s.settings.sslEnabled = true;
      s.settings.sslApplied = true;
      s.settings.loginMode = "domain";
      s.settings.internalPanelPort = internal;
      s.settings.httpsPort = s.settings.panelPort;
      fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
    } catch (e) { /* leave state untouched */ }
  ' "$(state_file)" "$internal_port" || true
}

init_state() {
  local port="$1" fresh="$2"
  local args=(init --port "$port")
  local out=""
  if [[ -n "${LOGIN_MODE:-}" ]]; then args+=(--login-mode "$LOGIN_MODE"); fi
  if [[ -n "$BASE_PATH" ]]; then args+=(--base-path "$BASE_PATH"); fi
  if [[ -n "$PUBLIC_IP" ]]; then args+=(--public-ip "$PUBLIC_IP"); fi
  if [[ -n "$DOMAIN" ]]; then args+=(--domain "$DOMAIN"); fi
  if [[ "$SSL_ENABLED" == "yes" && -n "$DOMAIN" ]]; then args+=(--ssl); fi
  if [[ "$fresh" != "yes" && -f "$(state_file)" ]]; then
    args+=(--force)   # explicit --reset on an existing state: keep basePath unless --base-path was given
  fi
  if [[ "$USE_ACTIVATION" == "yes" ]]; then
    # Default fresh-install mode: no password yet; the owner receives a
    # temp code and picks credentials on first sign-in.
    args+=(--activation)
    info "راه‌اندازی اولیهٔ پنل (ساخت state.json و کد موقت)..."
    if ! out="$(run_as_app "$port" "$NODE_BIN" "${APP_DIR}/src/cli.js" "${args[@]}" 2>&1)"; then
      printf '%s\n' "$out" >&2
      die "اجرای init ناموفق بود. خروجی بالا را بررسی کنید."
    fi
    ACTIVATION_CODE="$(printf '%s\n' "$out" | sed -n 's/^کد موقت: //p' | head -n 1 || true)"
    if [[ -z "$ACTIVATION_CODE" ]]; then
      printf '%s\n' "$out" >&2
      die "کد موقت از خروجی init خوانده نشد."
    fi
  else
    args+=(--password-stdin)
    info "راه‌اندازی اولیهٔ پنل (ساخت state.json و هش رمز عبور)..."
    if ! printf '%s\n' "$OWNER_PASSWORD" | run_as_app "$port" "$NODE_BIN" "${APP_DIR}/src/cli.js" "${args[@]}" >/dev/null; then
      die "اجرای init ناموفق بود. خروجی را با اجرای دستی همین دستور بررسی کنید."
    fi
  fi
  chown -R "$APP_USER:$APP_GROUP" "$DATA_DIR"
  ok "وضعیت اولیه ساخته شد."
}

write_unit() {
  cat > "$UNIT_FILE" <<EOF
[Unit]
Description=ProxyGate — self-hosted SOCKS5/MTProto proxy panel
Documentation=file://${APP_DIR}/README.md
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_GROUP}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${NODE_BIN} ${APP_DIR}/src/cli.js serve
Restart=always
RestartSec=3
TimeoutStopSec=20
LimitNOFILE=1048576
# Lets the unprivileged service bind the panel port and inbound ports below 1024 (e.g. 443 for MTProto FakeTLS).
AmbientCapabilities=CAP_NET_BIND_SERVICE
PrivateTmp=true
ProtectHome=true
# NOTE: NoNewPrivileges is intentionally NOT enabled: the panel calls ${HELPER_PATH} through sudo.

[Install]
WantedBy=multi-user.target
EOF
  chown root:root "$UNIT_FILE"
  chmod 0644 "$UNIT_FILE"
  systemctl daemon-reload
}

service_active() {
  systemctl is-active --quiet "${SERVICE_NAME}.service" 2>/dev/null
}

# Records in state.json that HTTPS is not active (used when Caddy or
# the helper could not apply it during installation).
mark_ssl_disabled() {
  "$NODE_BIN" -e '
    const fs = require("fs");
    const f = process.argv[1];
    try {
      const s = JSON.parse(fs.readFileSync(f, "utf8"));
      s.settings.sslEnabled = false;
      s.settings.sslApplied = false;
      fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
    } catch (e) { /* leave state untouched */ }
  ' "$(state_file)" || true
  chown "$APP_USER:$APP_GROUP" "$(state_file)" 2>/dev/null || true
}

# Returns 0 when something is already listening on the TCP port (uses ss from
# iproute2 when available; silently skips the check otherwise).
port_is_listening() {
  local port="$1"
  command -v ss >/dev/null 2>&1 || return 1
  [[ -n "$(ss -H -ltn "sport = :${port}" 2>/dev/null || true)" ]]
}

open_firewall_port() {
  local port="$1" proto="${2:-tcp}"
  [[ "$SKIP_FIREWALL" == "yes" ]] && return 0
  if command -v ufw >/dev/null 2>&1; then
    if LC_ALL=C ufw status 2>/dev/null | grep -q '^Status: active'; then
      if LC_ALL=C ufw allow "${port}/${proto}" >/dev/null 2>&1; then
        UFW_OPENED+=("${port}/${proto}")
      else
        warn "باز کردن پورت ${port}/${proto} در ufw ناموفق بود."
      fi
    fi
  fi
}

wait_healthy() {
  local port="$1" base="$2" i
  for i in $(seq 1 30); do
    if curl -fsS --max-time 2 "http://127.0.0.1:${port}${base}/api/meta" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# --------------------------------------------------------------------- main
main() {
  parse_args "$@"
  require_root
  check_os
  bootstrap_source
  require_source

  printf '%s\n' "${C_BOLD}ProxyGate — نصب‌کنندهٔ پنل مدیریت پروکسی${C_RESET}"
  printf '%s\n' "  سیستم‌عامل: ${PRETTY_NAME:-$OS_FAMILY} (${ARCH})"

  collect_settings

  export DEBIAN_FRONTEND=noninteractive
  install_prereqs
  install_node

  CADDY_OK="no"
  if ! install_caddy; then
    if [[ "$SSL_ENABLED" == "yes" ]]; then
      die "برای HTTPS نصب Caddy لازم است اما نصب آن ناموفق بود. بدون --ssl دوباره اجرا کنید یا Caddy را دستی نصب کنید."
    fi
    warn "Caddy نصب نشد؛ پنل بدون HTTPS کار می‌کند و می‌توانید بعداً Caddy را نصب و از پنل فعال کنید."
  fi

  TELEMT_OK="no"
  install_telemt || true

  ensure_user_and_dirs
  copy_app
  install_helper_and_sudoers
  write_env_file "$PANEL_PORT"

  local state_exists="no"
  [[ -f "$(state_file)" ]] && state_exists="yes"

  local need_init="no"
  if [[ "$state_exists" != "yes" || "$RESET_STATE" == "yes" ]]; then
    need_init="yes"
  fi

  if [[ "$need_init" == "yes" ]]; then
    if service_active; then
      info "توقف موقت سرویس برای راه‌اندازی اولیه..."
      systemctl stop "${SERVICE_NAME}.service" || true
    fi
    if [[ "$state_exists" == "yes" && "$RESET_STATE" == "yes" ]]; then
      warn "با --reset وضعیت قبلی (اینباندها، کاربران و بکاپ‌های ثبت‌شده در state) بازنویسی می‌شود. فایل‌های بکاپ در ${DATA_DIR}/backups دست‌نخورده می‌مانند."
      init_state "$PANEL_PORT" "no"
    else
      init_state "$PANEL_PORT" "yes"
    fi
  else
    ok "فایل وضعیت موجود در ${DATA_DIR} پیدا شد و حفظ می‌شود (برای ساخت مجدد از --reset استفاده کنید)."
    # Bring an existing state up to the current schema before reading ports
    # (legacy split panelPort/httpsPort layouts are migrated to one public port
    # plus an internal loopback port here).
    migrate_state >/dev/null || true
    local existing_port
    existing_port="$(state_get "settings.panelPort")"
    if [[ -n "$existing_port" && "$existing_port" != "$PANEL_PORT" ]]; then
      warn "پورت ذخیره‌شده در وضعیت موجود (${existing_port}) با --port درخواستی (${PANEL_PORT}) متفاوت است؛ پورت موجود (${existing_port}) استفاده می‌شود."
      PANEL_PORT="$existing_port"
    fi
    # On an existing installation the state file is authoritative for the
    # secret path, public host, domain and SSL; changing them is done from the
    # panel (or by re-running with --reset, which wipes the state).
    if [[ -n "${FLAG_BASE_PATH:-}" || -n "${FLAG_PUBLIC_IP:-}" || -n "${FLAG_DOMAIN:-}" || "$SSL_CHOICE" == "yes" ]]; then
      warn "چون فایل وضعیت از قبل وجود دارد، گزینه‌های --base-path/--public-ip/--domain/--ssl فقط هنگام ساخت اولیه (یا با --reset) اعمال می‌شوند. برای تغییر آن‌ها از بخش «دسترسی و دامنه» در پنل استفاده کنید."
    fi
  fi
  # The owner password is only needed by init; drop it from the shell as soon
  # as possible.
  unset OWNER_PASSWORD

  # Final values straight from state.json so the panel, env file, unit, Caddy
  # and the summary always agree.
  local actual_port actual_base actual_domain actual_ip actual_ssl actual_https_port actual_internal_port
  actual_port="$(state_get "settings.panelPort")"; actual_port="${actual_port:-$PANEL_PORT}"
  actual_base="$(state_get "settings.basePath")"
  actual_domain="$(state_get "settings.domain")"
  actual_ip="$(state_get "settings.publicIp")"
  actual_ssl="$(state_get "settings.sslEnabled")"
  actual_internal_port="$(migrate_state)"
  if [[ -z "$actual_internal_port" ]]; then actual_internal_port="18080"; fi
  # The unified public panel port is also the public HTTPS port when Caddy
  # fronts the panel.
  actual_https_port="$actual_port"
  PANEL_PORT="$actual_port"
  [[ -n "$actual_base" ]] || die "مسیر مخفی پنل از state.json خوانده نشد."
  write_env_file "$PANEL_PORT"

  # Make sure the port Node will bind is really ours before starting anything.
  # With active HTTPS Node listens on the internal loopback port and
  # Caddy owns the public panel port; otherwise Node owns the public port. When
  # the ProxyGate service is already active it is the process holding the port;
  # otherwise another service may be using it, so stop early with an actionable
  # message.
  local precheck_port="$PANEL_PORT"
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" && "$(state_get "settings.sslApplied")" == "true" ]]; then
    precheck_port="$actual_internal_port"
  fi
  if port_is_listening "$precheck_port" && ! service_active; then
    die "پورت ${precheck_port} در حال حاضر توسط سرویس دیگری استفاده می‌شود. با --port یک پورت آزاد انتخاب کنید یا سرویس استفاده‌کننده را متوقف کنید (فهرست پورت‌های اشغال: ss -ltnp)."
  fi

  # Apply HTTPS before the panel starts so its state and the Caddy
  # configuration agree from the first boot. The panel can also re-apply it
  # later from "دسترسی و دامنه".
  ssl_failed="no"
  local ssl_applied="no"
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" ]]; then
    if [[ "$CADDY_OK" == "yes" ]]; then
      info "اعمال HTTPS برای دامنهٔ ${actual_domain}..."
      # Caddy serves the unified public panel port and proxies to Node on the
      # internal loopback port.
      if "$HELPER_PATH" apply "$actual_domain" "$actual_internal_port" "$PANEL_PORT"; then
        ssl_applied="yes"
        mark_ssl_applied "$actual_internal_port" || true
      else
        ssl_failed="yes"
        actual_ssl="false"
        warn "اعمال HTTPS در این مرحله ناموفق بود (معمولاً به‌دلیل آماده نبودن DNS یا اشغال بودن پورت پنل/۸۰). پنل با HTTP راه‌اندازی می‌شود؛ پس از تنظیم DNS یا انتخاب پورت آزاد، از بخش «دسترسی و دامنه» دوباره ذخیره کنید تا SSL اعمال شود."
        mark_ssl_disabled || true
      fi
    else
      ssl_failed="yes"
      actual_ssl="false"
      warn "Caddy در دسترس نیست؛ HTTPS اعمال نشد. پس از نصب Caddy از بخش «دسترسی و دامنه» دوباره تلاش کنید."
      mark_ssl_disabled || true
    fi
  fi

  info "نصب سرویس systemd و راه‌اندازی پنل..."
  write_unit
  systemctl enable "${SERVICE_NAME}.service" >/dev/null 2>&1 || die "فعال‌سازی سرویس ${SERVICE_NAME} ناموفق بود."
  systemctl restart "${SERVICE_NAME}.service" || die "راه‌اندازی سرویس ${SERVICE_NAME} ناموفق بود."

  # When HTTPS is active the panel only listens on the internal
  # loopback port (Caddy answers on the public panel port).
  local health_port="$PANEL_PORT"
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" && "$ssl_applied" == "yes" ]]; then
    health_port="$actual_internal_port"
  fi
  if wait_healthy "$health_port" "$actual_base"; then
    ok "سرویس ${SERVICE_NAME} در حال اجراست و به درخواست‌ها پاسخ می‌دهد."
  else
    systemctl status "${SERVICE_NAME}.service" --no-pager -l >&2 || true
    journalctl -u "${SERVICE_NAME}.service" -n 40 --no-pager >&2 || true
    die "پنل ظرف ۳۰ ثانیه پاسخ نداد. لاگ‌های بالا را بررسی کنید."
  fi

  # Firewall (only when ufw is installed AND active; cloud security groups must
  # be opened separately). The public panel port is shared by HTTP and HTTPS;
  # port 80 additionally serves Caddy's ACME challenge and redirect.
  UFW_OPENED=()
  open_firewall_port "$PANEL_PORT" tcp
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" ]]; then
    open_firewall_port 80 tcp
  fi

  # ------------------------------------------------------------- summary ----
  # Precompute human-readable status strings as plain variables (avoids
  # fragile nested command substitutions inside printf).
  local ssl_summary telemt_summary
  if [[ "$ssl_applied" == "yes" ]]; then
    if [[ "$actual_https_port" == "443" ]]; then
      ssl_summary="فعال (Caddy + Let's Encrypt)"
    else
      ssl_summary="فعال (Caddy + Let's Encrypt، پورت ${actual_https_port})"
    fi
  elif [[ "$ssl_failed" == "yes" ]]; then
    ssl_summary="غیرفعال — اعمال ناموفق بود؛ پس از تنظیم DNS از بخش «دسترسی و دامنه» دوباره فعال کنید"
  elif [[ "$actual_ssl" == "true" && -n "$actual_domain" ]]; then
    ssl_summary="در انتظار اعمال از پنل"
  elif [[ "$actual_ssl" == "true" ]]; then
    ssl_summary="غیرفعال — دامنه‌ای ثبت نشده است"
  else
    ssl_summary="غیرفعال"
  fi
  if [[ "$TELEMT_OK" == "yes" ]]; then
    if [[ -n "${TELEMT_INSTALLED_VERSION:-}" ]]; then
      telemt_summary="${TELEMT_BIN} (نسخهٔ ${TELEMT_INSTALLED_VERSION})"
    else
      telemt_summary="${TELEMT_BIN} (از قبل نصب شده)"
    fi
  else
    telemt_summary="نصب نشد — اینباندهای MTProto کار نمی‌کنند (نصب‌کننده را دوباره اجرا کنید یا ${TELEMT_BIN} را دستی نصب کنید)"
  fi

  printf '\n%s\n\n' "${C_GREEN}${C_BOLD}✅ نصب ProxyGate کامل شد.${C_RESET}"
  printf '%s\n' "${C_BOLD}مشخصات پنل${C_RESET}"
  printf '  پورت پنل:          %s\n' "$PANEL_PORT"
  printf '  مسیر مخفی پنل:     %s/\n' "$actual_base"
  printf '  آی‌پی عمومی:        %s\n' "${actual_ip:-—}"
  printf '  دامنه:             %s\n' "${actual_domain:-—}"
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" ]]; then
    printf '  پورت HTTPS:        %s\n' "$actual_https_port"
  fi
  printf '  HTTPS:      %s\n' "$ssl_summary"
  printf '  موتور MTProto:     %s\n' "$telemt_summary"
  printf '  داده‌ها:            %s\n' "$DATA_DIR"
  printf '  برنامه:            %s\n' "$APP_DIR"
  printf '\n%s\n' "${C_BOLD}لینک‌های ورود${C_RESET}"
  run_as_app "$PANEL_PORT" "$NODE_BIN" "${APP_DIR}/src/cli.js" info 2>/dev/null | sed -n '/لینک‌های ورود/,$p' | tail -n +2 | sed 's/^/  /' || true
  if [[ "$ssl_failed" == "yes" ]]; then
    printf '  (HTTPS هنوز فعال نیست؛ فعلاً از لینک IP استفاده کنید و بعد از تنظیم DNS، SSL را از بخش «دسترسی و دامنه» فعال کنید.)\n'
  fi

  local owner_activated
  owner_activated="$(state_get "owner.activated")"
  if [[ "$owner_activated" != "true" ]]; then
    local activation_expires activation_expires_display
    activation_expires="$(state_get "owner.activation.expiresAt")"
    activation_expires_display="$activation_expires"
    if [[ -n "$activation_expires" ]]; then
      activation_expires_display="$(date -u -d "$activation_expires" '+%Y-%m-%d %H:%M UTC' 2>/dev/null || printf '%s' "$activation_expires")"
    fi
    printf '\n%s\n' "${C_BOLD}${C_YELLOW}🔐 فعال‌سازی مدیر اصلی (اولین ورود)${C_RESET}"
    if [[ -n "${ACTIVATION_CODE:-}" ]]; then
      printf '  کد موقت: %s\n' "$ACTIVATION_CODE"
      printf '  انقضای کد:          %s\n' "${activation_expires_display:-—}"
    else
      printf '  حساب مدیر اصلی از قبل در انتظار فعال‌سازی است؛ کد موقت فقط هنگام ساخت اولیه نمایش داده می‌شود.\n'
    fi
    printf '  لینک ورود را باز کنید، کد بالا را وارد کنید و نام کاربری و رمز عبور دلخواه خود را انتخاب کنید.\n'
    printf '  ساخت کد جدید (در صورت انقضا یا فراموشی): sudo proxygate temp-code\n'
  fi

  printf '\n%s\n' "${C_BOLD}نکته‌های مهم${C_RESET}"
  if [[ "$owner_activated" != "true" ]]; then
    printf '  • کد موقت فقط یک‌بار قابل استفاده است و فقط هش آن ذخیره می‌شود؛ پس از اولین ورود، رمز عبور شما نیز فقط به‌صورت هش نگهداری می‌شود.\n'
  else
    printf '  • رمز مدیر اصلی فقط به‌صورت هش ذخیره شده است؛ آن را در جای امن نگه دارید.\n'
  fi
  printf '  • اگر سرور فایروال ابری/گروه امنیتی دارد، پورت‌های پنل (%s) و پورت هر اینباند را باز کنید.\n' "$PANEL_PORT"
  if [[ "$actual_ssl" == "true" && -n "$actual_domain" ]]; then
    printf '  • برای HTTPS، رکورد A/AAAA دامنه باید به %s اشاره کند و پورت‌های 80 و %s باز باشند.\n' "${actual_ip:-IP سرور}" "$actual_https_port"
  elif [[ -z "$actual_domain" ]]; then
    printf '  • برای فعال‌سازی HTTPS، دامنه را در بخش «دسترسی و دامنه» وارد و SSL را فعال کنید.\n'
  fi
  if [[ ${#UFW_OPENED[@]} -gt 0 ]]; then
    printf '  • در ufw این پورت‌ها باز شد: %s\n' "${UFW_OPENED[*]}"
  fi
  printf '  • پورت‌های اینباندها را خودتان در فایروال باز کنید (پورت پیش‌فرض باز نیست).\n'
  printf '\n%s\n' "${C_BOLD}مدیریت سرویس${C_RESET}"
  printf '  وضعیت:   systemctl status %s\n' "$SERVICE_NAME"
  printf '  لاگ‌ها:   journalctl -u %s -f\n' "$SERVICE_NAME"
  printf '  راه‌اندازی مجدد: systemctl restart %s\n' "$SERVICE_NAME"
  printf '  وضعیت SSL: %s status\n' "$HELPER_PATH"
  printf '  فرمان‌ها:  proxygate status | proxygate info | sudo proxygate update --check\n'
  printf '  به‌روزرسانی: sudo proxygate update\n'
  printf '\n'
}

main "$@"
