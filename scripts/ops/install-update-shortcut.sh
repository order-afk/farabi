#!/usr/bin/env bash
# Installs an Xfce/desktop launcher ("FARABİ Güncelle") pointing to update-pardus.sh --pause.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_REPO_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
REPO_DIR="${DEFAULT_REPO_DIR}"
DESKTOP_DIR=""

print_usage() {
  cat <<'EOF'
Kullanım: bash scripts/ops/install-update-shortcut.sh [seçenekler]

Seçenekler:
  --desktop-dir <DİZİN>  Kısayolun oluşturulacağı masaüstü dizini.
  --repo-dir <DİZİN>     FARABİ proje klasörü yolu (varsayılan: betiğin bulunduğu depo).
  --help, -h             Bu yardım metnini gösterir.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --desktop-dir)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "HATA: --desktop-dir parametresi bir dizin yolu gerektirir." >&2
        exit 1
      fi
      DESKTOP_DIR="$2"
      shift 2
      ;;
    --repo-dir)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "HATA: --repo-dir parametresi bir dizin yolu gerektirir." >&2
        exit 1
      fi
      REPO_DIR="$2"
      shift 2
      ;;
    --help|-h)
      print_usage
      exit 0
      ;;
    *)
      echo "HATA: Bilinmeyen parametre: $1" >&2
      print_usage >&2
      exit 1
      ;;
  esac
done

# Normalize REPO_DIR to an absolute path.
if [[ ! -d "${REPO_DIR}" ]]; then
  echo "HATA: Proje klasörü bulunamadı: ${REPO_DIR}" >&2
  exit 1
fi
REPO_DIR="$(cd "${REPO_DIR}" && pwd)"

UPDATER_SCRIPT="${REPO_DIR}/scripts/ops/update-pardus.sh"
if [[ ! -f "${UPDATER_SCRIPT}" ]]; then
  echo "HATA: Güncelleme betiği bulunamadı: ${UPDATER_SCRIPT}" >&2
  exit 1
fi

# Resolve desktop directory if not explicitly provided.
if [[ -z "${DESKTOP_DIR}" ]]; then
  if command -v xdg-user-dir >/dev/null 2>&1; then
    XDG_DESKTOP="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
    if [[ -n "${XDG_DESKTOP}" && "${XDG_DESKTOP}" != "${HOME}" ]]; then
      DESKTOP_DIR="${XDG_DESKTOP}"
    fi
  fi
fi
if [[ -z "${DESKTOP_DIR}" ]]; then
  if [[ -d "${HOME}/Masaüstü" ]]; then
    DESKTOP_DIR="${HOME}/Masaüstü"
  else
    DESKTOP_DIR="${HOME}/Desktop"
  fi
fi

mkdir -p "${DESKTOP_DIR}"
DESKTOP_DIR="$(cd "${DESKTOP_DIR}" && pwd)"

LOGO_PATH="${REPO_DIR}/docs/assets/readme/logo.svg"
if [[ -f "${LOGO_PATH}" ]]; then
  ICON_VALUE="${LOGO_PATH}"
else
  ICON_VALUE="system-software-update"
fi

# Escape double-quote-special characters per the XDG Desktop Entry Exec quoting spec.
quote_desktop_arg() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//\`/\\\`}"
  s="${s//\$/\\\$}"
  printf '"%s"' "${s}"
}

QUOTED_UPDATER="$(quote_desktop_arg "${UPDATER_SCRIPT}")"
TARGET_FILE="${DESKTOP_DIR}/Farabi-Guncelle.desktop"
TMP_FILE="$(mktemp "${DESKTOP_DIR}/.Farabi-Guncelle.desktop.XXXXXX")"
trap 'rm -f "${TMP_FILE}"' EXIT

cat > "${TMP_FILE}" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=FARABİ Güncelle
Comment=FARABİ okul kütüphanesi sistemini güvenli şekilde günceller
Exec=bash ${QUOTED_UPDATER} --pause
Icon=${ICON_VALUE}
Terminal=true
Categories=Utility;System;
StartupNotify=false
EOF

chmod 755 "${TMP_FILE}"
mv -f "${TMP_FILE}" "${TARGET_FILE}"
trap - EXIT

# Best-effort mark as trusted on Xfce/GVFS; never fail in headless/CI environments.
if command -v gio >/dev/null 2>&1; then
  gio set "${TARGET_FILE}" metadata::trusted true >/dev/null 2>&1 || true
fi

echo "Masaüstü kısayolu oluşturuldu: ${TARGET_FILE}"
echo "Kullanım: Masaüstündeki 'FARABİ Güncelle' simgesine çift tıklayarak güncellemeyi başlatabilirsiniz."
