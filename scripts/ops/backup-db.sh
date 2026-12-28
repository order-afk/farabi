#!/usr/bin/env bash
# Backs up the database into backups/. Run it on the server at any time; the farabi-backup container
# of docker-compose.lan.yml runs it once a day with --gunluk.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${REPO_ROOT}/docker-compose.lan.yml}"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env.lan}"
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups}"

# Set by the upgrade and restore scripts. It marks the file name and keeps old backups: the oldest
# one may be exactly the file that is being restored.
LABEL=""
DAILY=false
if [[ "${1:-}" == "--etiket" && "${2:-}" =~ ^[a-z-]+$ ]]; then
  LABEL="-$2"
elif [[ $# -eq 1 && "$1" == "--gunluk" ]]; then
  DAILY=true
elif [[ $# -gt 0 ]]; then
  echo "Kullanım: bash scripts/ops/backup-db.sh [--gunluk | --etiket <ad>]" >&2
  echo "  --gunluk  Yalnızca bugünün yedeği henüz yoksa yedek alır." >&2
  exit 1
fi

# The farabi-backup container has the PostgreSQL tools and gets its settings from Compose. On the
# server, the tools of the postgres container are used.
in_postgres=()
if [[ "${FARABI_BACKUP_CONTAINER:-}" != "1" ]]; then
  if [[ ! -f "${ENV_FILE}" ]]; then
    echo "HATA: Ortam dosyası bulunamadı: ${ENV_FILE}" >&2
    echo "Önce bash scripts/ops/setup-pardus.sh komutunu çalıştırın." >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a

  in_postgres=(docker compose)
  if [[ -n "${COMPOSE_PROJECT_NAME:-}" ]]; then
    in_postgres+=(-p "${COMPOSE_PROJECT_NAME}")
  fi
  in_postgres+=(-f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T postgres)
fi

POSTGRES_DB="${POSTGRES_DB:-farabi}"
POSTGRES_USER="${POSTGRES_USER:-farabi}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

# A labelled backup holds the state before an upgrade or a restore, so it is not the day's backup.
if [[ "${DAILY}" == "true" ]] &&
  compgen -G "${BACKUP_DIR}/farabi-db-$(date +%F)_??????.dump" >/dev/null; then
  exit 0
fi

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

TIMESTAMP="$(date +%Y-%m-%d_%H%M%S)"
DUMP_FILE="${BACKUP_DIR}/farabi-db-${TIMESTAMP}${LABEL}.dump"
SUM_FILE="${DUMP_FILE}.sha256"
# Only a verified backup gets its final name, so a broken one is never restored or copied to USB.
PARTIAL_FILE="${DUMP_FILE}.partial"
trap 'rm -f "${PARTIAL_FILE}"' EXIT

echo "==> FARABİ veritabanı yedeği alınıyor: ${DUMP_FILE}"
(
  umask 077
  "${in_postgres[@]}" \
    pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -Fc > "${PARTIAL_FILE}"
)

if [[ ! -s "${PARTIAL_FILE}" ]]; then
  echo "HATA: Oluşturulan yedek dosyası boş!" >&2
  exit 1
fi

echo "==> Yedek bütünlüğü pg_restore --list ile doğrulanıyor..."
"${in_postgres[@]}" pg_restore --list < "${PARTIAL_FILE}" >/dev/null
mv "${PARTIAL_FILE}" "${DUMP_FILE}"
chmod 600 "${DUMP_FILE}"

(
  cd "${BACKUP_DIR}"
  sha256sum "$(basename "${DUMP_FILE}")" > "$(basename "${SUM_FILE}")"
)
chmod 600 "${SUM_FILE}"

# Administrators see the age of this record in "Ayarlar & Yedek". A database from before the table
# existed has nowhere to keep it.
if ! "${in_postgres[@]}" \
  psql -X -q -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -v ON_ERROR_STOP=1 \
  -v file_name="$(basename "${DUMP_FILE}")" >/dev/null <<'EOF'
SELECT to_regclass('public.backup_runs') IS NOT NULL AS has_table \gset
\if :has_table
INSERT INTO backup_runs (file_name) VALUES (:'file_name');
\endif
EOF
then
  echo "UYARI: Yedek alındı, ancak yönetim ekranındaki son yedek bilgisi güncellenemedi." >&2
fi

if [[ -z "${LABEL}" ]]; then
  echo "==> ${RETENTION_DAYS} günden eski yedekler temizleniyor..."
  find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name "farabi-db-*.dump" -o -name "farabi-db-*.dump.sha256" \) -mtime +"${RETENTION_DAYS}" -delete
fi

echo "Yedekleme tamamlandı:"
echo "  Dosya  : ${DUMP_FILE}"
echo "  Özet   : ${SUM_FILE}"
echo "  Boyut  : $(du -h "${DUMP_FILE}" | awk '{print $1}')"
