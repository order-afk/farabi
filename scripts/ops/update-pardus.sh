#!/usr/bin/env bash
# Safe one-click updater for FARABİ deployed on Pardus / Linux school library PCs.
# Checks origin/main, guards against dirty trees / low disk / network drops, takes a
# verified pre-update backup, pulls fast-forward, rebuilds via setup-pardus.sh (preserving
# LAN TLS), and checks service health without ever logging secrets or PII.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env.lan}"
TLS_CERT_FILE="${TLS_CERT_FILE:-${REPO_ROOT}/docker/tls/farabi-lan.crt}"
MIN_FREE_DISK_MB="${MIN_FREE_DISK_MB:-500}"

MODE="update"
ASSUME_YES=false
PAUSE=false
TLS_OVERRIDE=""
BACKUP_COMPLETED=false
LOG_ENABLED=false
LOG_FILE=""

print_usage() {
  cat <<'EOF'
Kullanım: bash scripts/ops/update-pardus.sh [seçenekler]

Seçenekler:
  --check      Uzak depoda (origin/main) yeni sürüm olup olmadığını kontrol eder; değişiklik yapmaz.
  --dry-run    Çalıştırılacak adımları ve algılanan HTTPS (TLS) durumunu gösterir; değişiklik yapmaz.
  --yes, -y    Onay sorusunu atlar (otomatik testler veya BTR kullanımı için).
  --pause      İşlem sonunda (başarı veya hata durumunda) Enter tuşuna basılana kadar pencereyi açık tutar.
  --with-tls   HTTPS (port 8443) modunu zorla etkinleştirir.
  --no-tls     Yalnızca HTTP (port 8080) modunu zorla kullanır.
  --help, -h   Bu yardım metnini gösterir.
EOF
}

for arg in "$@"; do
  case "${arg}" in
    --check)
      MODE="check"
      ;;
    --dry-run)
      MODE="dry-run"
      ;;
    --yes|-y)
      ASSUME_YES=true
      ;;
    --pause)
      PAUSE=true
      ;;
    --with-tls)
      if [[ "${TLS_OVERRIDE}" == "off" ]]; then
        echo "HATA: --with-tls ve --no-tls aynı anda kullanılamaz." >&2
        exit 1
      fi
      TLS_OVERRIDE="on"
      ;;
    --no-tls)
      if [[ "${TLS_OVERRIDE}" == "on" ]]; then
        echo "HATA: --with-tls ve --no-tls aynı anda kullanılamaz." >&2
        exit 1
      fi
      TLS_OVERRIDE="off"
      ;;
    --help|-h)
      print_usage
      exit 0
      ;;
    *)
      echo "HATA: Bilinmeyen parametre: ${arg}" >&2
      print_usage >&2
      exit 1
      ;;
  esac
done

log_line() {
  local level="$1"
  local message="$2"
  if [[ "${LOG_ENABLED}" == "true" && -n "${LOG_FILE}" ]]; then
    printf '[%s] [%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "${level}" "${message}" >> "${LOG_FILE}" 2>/dev/null || true
  fi
}

say() {
  echo "$1"
  log_line "INFO" "$1"
}

warn() {
  echo "$1" >&2
  log_line "WARN" "$1"
}

on_exit() {
  local exit_code=$?
  if [[ "${exit_code}" -ne 0 ]]; then
    log_line "ERROR" "Güncelleme hata kodu ile sonlandı: ${exit_code}"
    if [[ "${BACKUP_COMPLETED}" == "true" ]]; then
      echo "" >&2
      echo "Verileriniz güncelleme öncesi yedeklendi. Bu ekranın fotoğrafını çekip BTR öğretmenine / okul yöneticisine iletin." >&2
    fi
  fi
  if [[ "${PAUSE}" == "true" ]]; then
    echo ""
    read -r -p "Bu pencereyi kapatmak için Enter tuşuna basın..." _ || true
  fi
  exit "${exit_code}"
}
trap on_exit EXIT

# Read a single non-secret setting from .env.lan without executing the file or exposing secrets.
read_env_value() {
  local key="$1"
  local file="$2"
  [[ -f "${file}" ]] || return 0
  awk -v k="${key}" '
    {
      line = $0
      sub(/^[ \t]*export[ \t]+/, "", line)
      if (index(line, k "=") == 1) {
        val = substr(line, length(k) + 2)
        gsub(/^[ \t]+|[ \t\r]+$/, "", val)
        if ((val ~ /^".*"$/) || (val ~ /^\047.*\047$/)) {
          val = substr(val, 2, length(val) - 2)
        }
        found = val
      }
    }
    END { if (found != "") print found }
  ' "${file}"
}

read_package_version() {
  local json_text="$1"
  printf '%s\n' "${json_text}" | awk -F'"' '/"version"[ \t]*:/ { print $4; exit }'
}

# Detect ports and backup directory without sourcing .env.lan secrets.
ENV_FARABI_PORT="$(read_env_value "FARABI_PORT" "${ENV_FILE}")"
ENV_FARABI_TLS_PORT="$(read_env_value "FARABI_TLS_PORT" "${ENV_FILE}")"
ENV_COOKIE_SECURE="$(read_env_value "COOKIE_SECURE" "${ENV_FILE}")"
ENV_BACKUP_DIR="$(read_env_value "BACKUP_DIR" "${ENV_FILE}")"

FARABI_PORT="${FARABI_PORT:-${ENV_FARABI_PORT:-8080}}"
FARABI_TLS_PORT="${FARABI_TLS_PORT:-${ENV_FARABI_TLS_PORT:-8443}}"
BACKUP_DIR="${BACKUP_DIR:-${ENV_BACKUP_DIR:-${REPO_ROOT}/backups}}"
# Resolve relative BACKUP_DIR against REPO_ROOT to match docker-compose.lan.yml.
if [[ "${BACKUP_DIR}" != /* ]]; then
  BACKUP_DIR="${REPO_ROOT}/${BACKUP_DIR}"
fi
LOG_FILE="${BACKUP_DIR}/farabi-update.log"

# Detect LAN TLS mode matching setup-pardus.sh / setup-lan-tls.sh conventions.
USE_TLS=false
TLS_REASON="varsayılan (HTTP)"
if [[ "${TLS_OVERRIDE}" == "on" ]]; then
  USE_TLS=true
  TLS_REASON="--with-tls ile zorlandı"
elif [[ "${TLS_OVERRIDE}" == "off" ]]; then
  USE_TLS=false
  TLS_REASON="--no-tls ile kapatıldı"
else
  if [[ "${ENV_COOKIE_SECURE,,}" == "true" ]]; then
    USE_TLS=true
    TLS_REASON=".env.lan içinde COOKIE_SECURE=true algılandı"
  elif [[ -f "${TLS_CERT_FILE}" ]]; then
    USE_TLS=true
    TLS_REASON="docker/tls/farabi-lan.crt sertifikası algılandı"
  fi
fi

# Enable timestamped log file only when running an actual update.
if [[ "${MODE}" == "update" ]]; then
  mkdir -p "${BACKUP_DIR}"
  chmod 700 "${BACKUP_DIR}"
  LOG_ENABLED=true
  log_line "INFO" "=== FARABİ güncelleme kontrolü başlatıldı ==="
fi

echo "==> FARABİ Güncelleme Aracı"

# 1. Verify git is installed.
if ! command -v git >/dev/null 2>&1; then
  warn "HATA: git komutu bulunamadı. BTR öğretmeni şu komutla kurabilir: sudo apt-get install -y git"
  exit 1
fi

# 2. Verify Docker access before touching anything (skip only for --check).
if [[ "${MODE}" != "check" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    warn "HATA: Docker kurulu değil veya PATH içinde bulunamadı."
    warn "İlk kurulum için docs/devir-kilavuzu.md belgesine bakın."
    exit 1
  fi
  DOCKER_INFO_ERR=""
  if ! DOCKER_INFO_ERR="$(docker info 2>&1 >/dev/null)"; then
    if printf '%s' "${DOCKER_INFO_ERR}" | grep -Eqi 'permission denied|docker\.sock'; then
      warn "HATA: Docker servisine erişim izniniz yok (docker.sock izni)."
      warn "Çözüm: Kullanıcınızı docker grubuna ekleyip oturumu kapatıp yeniden açın:"
      warn "  sudo usermod -aG docker \"\$USER\""
      warn "Ardından bilgisayarda oturumu kapatıp tekrar açın ve FARABİ Güncelle'yi yeniden çalıştırın."
    else
      warn "HATA: Docker servisi şu anda çalışmıyor veya erişilemiyor."
      warn "BTR öğretmeninden Docker servisini kontrol etmesini isteyin (sudo systemctl status docker)."
    fi
    exit 1
  fi
fi

# 3. Verify branch is main and tracked working tree is clean.
CURRENT_BRANCH="$(git -C "${REPO_ROOT}" rev-parse --abbrev-ref HEAD)"
if [[ "${CURRENT_BRANCH}" != "main" ]]; then
  warn "HATA: Sistem şu anda '${CURRENT_BRANCH}' dalında; güvenli güncelleme yalnızca 'main' dalında yapılır."
  warn "Mevcut verileriniz ve çalışan servis etkilenmedi. BTR öğretmenine bu ekranın fotoğrafını iletin."
  exit 1
fi

DIRTY_TRACKED="$(git -C "${REPO_ROOT}" status --porcelain --untracked-files=no)"
if [[ -n "${DIRTY_TRACKED}" ]]; then
  warn "HATA: Kurulum klasöründe yerel değişiklikler bulundu; güncelleme güvenlik nedeniyle durduruldu."
  warn "Mevcut verileriniz ve çalışan servis etkilenmedi. Değiştirilen dosyalar:"
  printf '%s\n' "${DIRTY_TRACKED}" >&2
  warn "BTR öğretmenine / okul yöneticisine bu ekranın fotoğrafını iletin."
  exit 1
fi

# 4. Fetch latest origin/main without modifying local files or containers.
say "==> Yeni sürüm kontrol ediliyor (GitHub)..."
if ! git -C "${REPO_ROOT}" fetch --quiet origin main; then
  warn "HATA: Güncelleme sunucusuna (GitHub) ulaşılamadı."
  warn "MEB okul ağı güvenlik duvarı, 503 veya SSL engeli bağlantıyı kesmiş olabilir."
  warn "Mevcut verileriniz ve çalışan FARABİ servisi hiç etkilenmedi."
  warn "Gerekirse telefonun USB internet paylaşımını geçici olarak açıp tekrar deneyin."
  exit 1
fi

LOCAL_SHA="$(git -C "${REPO_ROOT}" rev-parse HEAD)"
REMOTE_SHA="$(git -C "${REPO_ROOT}" rev-parse origin/main)"

CURRENT_VERSION="bilinmiyor"
if [[ -f "${REPO_ROOT}/package.json" ]]; then
  CURRENT_VERSION="$(read_package_version "$(cat "${REPO_ROOT}/package.json")")"
  CURRENT_VERSION="${CURRENT_VERSION:-bilinmiyor}"
fi

# 5. Fast-exit if already up to date.
if [[ "${LOCAL_SHA}" == "${REMOTE_SHA}" ]]; then
  say "FARABİ zaten güncel (v${CURRENT_VERSION}). Herhangi bir işlem gerekmiyor."
  exit 0
fi

# Verify fast-forward update is possible before proceeding.
if ! git -C "${REPO_ROOT}" merge-base --is-ancestor "${LOCAL_SHA}" "${REMOTE_SHA}"; then
  warn "HATA: Yerel sürüm ile uzak depo (origin/main) geçmişi ayrışmış; otomatik güncelleme durduruldu."
  warn "Mevcut verileriniz ve çalışan servis etkilenmedi. BTR öğretmenine bu ekranın fotoğrafını iletin."
  exit 1
fi

INCOMING_COUNT="$(git -C "${REPO_ROOT}" rev-list --count "${LOCAL_SHA}..${REMOTE_SHA}")"
REMOTE_VERSION="${CURRENT_VERSION}"
if REMOTE_PKG_JSON="$(git -C "${REPO_ROOT}" show origin/main:package.json 2>/dev/null)"; then
  PARSED_REMOTE_VERSION="$(read_package_version "${REMOTE_PKG_JSON}")"
  if [[ -n "${PARSED_REMOTE_VERSION}" ]]; then
    REMOTE_VERSION="${PARSED_REMOTE_VERSION}"
  fi
fi

say ""
say "Yeni bir FARABİ güncellemesi mevcut:"
say "  Mevcut sürüm  : v${CURRENT_VERSION} (${LOCAL_SHA:0:7})"
say "  Yeni sürüm    : v${REMOTE_VERSION} (${REMOTE_SHA:0:7}, ${INCOMING_COUNT} yeni değişiklik)"
say "  Bağlantı modu : $([[ "${USE_TLS}" == "true" ]] && echo "HTTPS (port ${FARABI_TLS_PORT})" || echo "HTTP (port ${FARABI_PORT})") — ${TLS_REASON}"
say ""
echo "Öne çıkan değişiklikler:"
git -C "${REPO_ROOT}" log --oneline -n 5 "${LOCAL_SHA}..${REMOTE_SHA}" | sed 's/^/  - /'
say ""

if [[ "${MODE}" == "check" ]]; then
  exit 0
fi

# 6. Check free disk space on the repo/backup partition.
CHECK_DISK_PATH="${REPO_ROOT}"
if [[ -d "${BACKUP_DIR}" ]]; then
  CHECK_DISK_PATH="${BACKUP_DIR}"
fi
FREE_KB="$(df -Pk "${CHECK_DISK_PATH}" | awk 'NR==2 { print $4 }')"
FREE_MB=$((FREE_KB / 1024))
if (( FREE_MB < MIN_FREE_DISK_MB )); then
  warn "HATA: Diskte yeterli boş alan yok (${FREE_MB} MB boş, en az ${MIN_FREE_DISK_MB} MB gerekli)."
  warn "Güncelleme başlatılmadı; mevcut verileriniz ve çalışan servis etkilenmedi."
  warn "Eski gereksiz dosyaları temizleyip veya BTR öğretmenine danışıp tekrar deneyin."
  exit 1
fi

SETUP_CMD=("bash" "scripts/ops/setup-pardus.sh")
if [[ "${USE_TLS}" == "true" ]]; then
  SETUP_CMD+=("--with-tls")
fi

if [[ "${MODE}" == "dry-run" ]]; then
  echo "==> Deneme modu (--dry-run): Hiçbir değişiklik yapılmadı."
  echo "  1) Ön yedek : bash scripts/ops/backup-db.sh --etiket guncelleme-oncesi"
  echo "  2) Güncelle : git pull --ff-only origin main"
  echo "  3) Kurulum  : ${SETUP_CMD[*]}"
  if [[ "${USE_TLS}" == "true" ]]; then
    echo "  4) Sağlık   : https://127.0.0.1:${FARABI_TLS_PORT}/health (ve http://127.0.0.1:${FARABI_PORT}/health)"
  else
    echo "  4) Sağlık   : http://127.0.0.1:${FARABI_PORT}/health"
  fi
  echo "  Disk alanı  : ${FREE_MB} MB boş"
  exit 0
fi

# 7. Confirm before starting the 5–10 minute rebuild.
echo "ÖNEMLİ: Eski okul bilgisayarlarında güncelleme yaklaşık 5–10 dakika sürebilir."
echo "Bu işlemi yalnızca kütüphane boşken (öğrencilere ödünç/iade yapılmıyorken) başlatın."
echo "Verileriniz başlamadan önce otomatik olarak yedeklenecektir."
echo ""

if [[ "${ASSUME_YES}" != "true" ]]; then
  read -r -p "Güncellemeyi başlatmak istiyor musunuz? (E/h): " CONFIRM || true
  case "${CONFIRM:-h}" in
    e|E|evet|EVET|Evet)
      ;;
    *)
      say "Güncelleme kullanıcı tarafından iptal edildi. Hiçbir değişiklik yapılmadı."
      exit 0
      ;;
  esac
fi

# 8. Backup first — abort before pulling or restarting if backup fails.
say "==> [1/4] Güncelleme öncesi veritabanı yedeği alınıyor..."
if ! bash "${SCRIPT_DIR}/backup-db.sh" --etiket guncelleme-oncesi; then
  warn "HATA: Güncelleme öncesi yedek alınamadığı için işlem durduruldu."
  warn "Kod güncellenmedi ve çalışan FARABİ servisi yeniden başlatılmadı."
  warn "Bu ekranın fotoğrafını çekip BTR öğretmenine / okul yöneticisine iletin."
  exit 1
fi
BACKUP_COMPLETED=true
log_line "INFO" "Güncelleme öncesi yedek başarıyla alındı."

# 9. Pull updates strictly fast-forward.
say "==> [2/4] Yeni sürüm indiriliyor..."
if ! git -C "${REPO_ROOT}" pull --ff-only origin main; then
  warn "HATA: Yeni sürüm dosyaları indirilemedi (git pull --ff-only başarısız)."
  exit 1
fi

# 10. Rebuild and restart using setup-pardus.sh with detected TLS flag.
say "==> [3/4] Güncelleme sürüyor (eski bilgisayarlarda 5–10 dakika sürebilir), bu pencereyi kapatmayın..."
if [[ "${USE_TLS}" == "true" ]]; then
  log_line "INFO" "setup-pardus.sh --with-tls çalıştırılıyor."
  bash "${SCRIPT_DIR}/setup-pardus.sh" --with-tls
else
  log_line "INFO" "setup-pardus.sh çalıştırılıyor."
  bash "${SCRIPT_DIR}/setup-pardus.sh"
fi

# 11. Verify external health endpoint.
check_health_url() {
  local url="$1"
  local insecure="${2:-false}"
  local attempt
  for attempt in $(seq 1 10); do
    if command -v curl >/dev/null 2>&1; then
      if [[ "${insecure}" == "true" ]]; then
        curl -fsSk --max-time 5 "${url}" >/dev/null 2>&1 && return 0
      else
        curl -fsS --max-time 5 "${url}" >/dev/null 2>&1 && return 0
      fi
    elif command -v wget >/dev/null 2>&1; then
      if [[ "${insecure}" == "true" ]]; then
        wget -q --no-check-certificate --timeout=5 -O /dev/null "${url}" >/dev/null 2>&1 && return 0
      else
        wget -q --timeout=5 -O /dev/null "${url}" >/dev/null 2>&1 && return 0
      fi
    else
      return 0
    fi
    sleep 2
  done
  return 1
}

say "==> [4/4] Servis sağlığı doğrulanıyor..."
HTTP_HEALTH_URL="http://127.0.0.1:${FARABI_PORT}/health"
if ! check_health_url "${HTTP_HEALTH_URL}" "false"; then
  warn "HATA: HTTP sağlık kontrolü başarısız (${HTTP_HEALTH_URL})."
  exit 1
fi
if [[ "${USE_TLS}" == "true" ]]; then
  HTTPS_HEALTH_URL="https://127.0.0.1:${FARABI_TLS_PORT}/health"
  if ! check_health_url "${HTTPS_HEALTH_URL}" "true"; then
    warn "HATA: HTTPS sağlık kontrolü başarısız (${HTTPS_HEALTH_URL})."
    exit 1
  fi
fi

UPDATED_VERSION="${REMOTE_VERSION}"
if [[ -f "${REPO_ROOT}/package.json" ]]; then
  UPDATED_VERSION="$(read_package_version "$(cat "${REPO_ROOT}/package.json")")"
  UPDATED_VERSION="${UPDATED_VERSION:-${REMOTE_VERSION}}"
fi

say ""
say "FARABİ güncellemesi başarıyla tamamlandı! (Yeni sürüm: v${UPDATED_VERSION})"
say "Lütfen tarayıcıda F5 tuşuna basarak sayfayı yenileyin ve sol alttaki sürüm numarasını kontrol edin."
if [[ "${USE_TLS}" == "true" ]]; then
  say "Erişim: https://127.0.0.1:${FARABI_TLS_PORT}"
else
  say "Erişim: http://127.0.0.1:${FARABI_PORT}"
fi
log_line "INFO" "=== Güncelleme tamamlandı: v${UPDATED_VERSION} ==="
