import {
  damageReportDtoSchema,
  damageReportMutationResponseSchema,
  paginatedDamageReportsResponseSchema,
  type CreateDamageReportInput,
  type DamageReportDto,
  type DamageReportMutationResponse,
  type DamageReportStatus,
  type DamageSeverity,
  type DamageType,
  type PaginatedDamageReportsResponse,
  type UpdateDamageReportInput,
} from "@farabi/shared";
import {
  authorizedFetch,
  extractError,
  requestJson,
  toQueryString,
} from "./api-client";
import type { DownloadedFile } from "./transfer-client";

const BASE = "/api/v1/damage-reports";

function parseFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return fallback;
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  return plainMatch?.[1]?.trim() || fallback;
}

export type DamageReportListParams = {
  page?: number;
  limit?: number;
  status?: DamageReportStatus;
  severity?: DamageSeverity;
  damageType?: DamageType;
  copyId?: string;
  q?: string;
  fromDate?: string;
  toDate?: string;
};

export function listDamageReports(
  params: DamageReportListParams = {},
  options?: { signal?: AbortSignal },
): Promise<PaginatedDamageReportsResponse> {
  return requestJson(
    `${BASE}${toQueryString(params)}`,
    paginatedDamageReportsResponseSchema,
    "Hasar kayıtları yüklenemedi.",
    options?.signal ? { signal: options.signal } : {},
  );
}

export function getDamageReport(reportId: string): Promise<DamageReportDto> {
  return requestJson(
    `${BASE}/${encodeURIComponent(reportId)}`,
    damageReportDtoSchema,
    "Hasar kaydı ayrıntısı yüklenemedi.",
  );
}

export function createDamageReport(
  input: CreateDamageReportInput,
): Promise<DamageReportMutationResponse> {
  return requestJson(
    BASE,
    damageReportMutationResponseSchema,
    "Hasar kaydı oluşturulamadı.",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function updateDamageReport(
  reportId: string,
  input: UpdateDamageReportInput,
): Promise<DamageReportMutationResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(reportId)}`,
    damageReportMutationResponseSchema,
    "Hasar kaydı güncellenemedi.",
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export async function downloadDamageReportsPdf(
  params: Omit<DamageReportListParams, "page" | "limit" | "copyId"> = {},
): Promise<DownloadedFile> {
  const res = await authorizedFetch(
    `${BASE}/report/pdf${toQueryString(params)}`,
    {
      method: "GET",
      headers: { Accept: "application/pdf" },
    },
  );
  if (!res.ok) {
    throw await extractError(res, "Hasar özeti PDF dosyası indirilemedi.");
  }
  const blob = await res.blob();
  const filename = parseFilename(
    res.headers.get("content-disposition"),
    "farabi-hasar-ozeti.pdf",
  );
  return { blob, filename };
}
