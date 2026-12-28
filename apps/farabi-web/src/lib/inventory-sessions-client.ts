import {
  inventoryReconcileResponseSchema,
  inventorySessionDtoSchema,
  paginatedInventoryMissingResponseSchema,
  paginatedInventoryScansResponseSchema,
  paginatedInventorySessionsResponseSchema,
  recordInventoryScanResponseSchema,
  type CreateInventorySessionInput,
  type InventoryReconcileResponse,
  type InventoryScanResult,
  type InventorySessionDto,
  type InventorySessionStatus,
  type PaginatedInventoryMissingResponse,
  type PaginatedInventoryScansResponse,
  type PaginatedInventorySessionsResponse,
  type RecordInventoryScanResponse,
  type UpdateInventorySessionInput,
} from "@farabi/shared";
import {
  authorizedFetch,
  extractError,
  requestJson,
  toQueryString,
} from "./api-client";
import type { DownloadedFile } from "./transfer-client";

const BASE = "/api/v1/inventory/sessions";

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

export function listInventorySessions(params: {
  page?: number;
  limit?: number;
  status?: InventorySessionStatus;
}): Promise<PaginatedInventorySessionsResponse> {
  return requestJson(
    `${BASE}${toQueryString(params)}`,
    paginatedInventorySessionsResponseSchema,
    "Sayım oturumları yüklenemedi.",
  );
}

export function createInventorySession(
  input: CreateInventorySessionInput,
): Promise<InventorySessionDto> {
  return requestJson(
    BASE,
    inventorySessionDtoSchema,
    "Sayım oturumu başlatılamadı.",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getInventorySession(
  sessionId: string,
): Promise<InventorySessionDto> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}`,
    inventorySessionDtoSchema,
    "Sayım oturumu yüklenemedi.",
  );
}

export function transitionInventorySession(
  sessionId: string,
  action: UpdateInventorySessionInput["action"],
): Promise<InventorySessionDto> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}`,
    inventorySessionDtoSchema,
    "Sayım oturumu durumu güncellenemedi.",
    {
      method: "PATCH",
      body: JSON.stringify({ action }),
    },
  );
}

export function recordInventoryScan(
  sessionId: string,
  code: string,
): Promise<RecordInventoryScanResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/scans`,
    recordInventoryScanResponseSchema,
    "Barkod okutma kaydedilemedi.",
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
  );
}

export function listInventoryScans(
  sessionId: string,
  params: {
    page?: number;
    limit?: number;
    result?: InventoryScanResult;
  },
): Promise<PaginatedInventoryScansResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/scans${toQueryString(params)}`,
    paginatedInventoryScansResponseSchema,
    "Okutma kayıtları yüklenemedi.",
  );
}

export function listInventoryMissing(
  sessionId: string,
  params: {
    page?: number;
    limit?: number;
    q?: string;
  },
): Promise<PaginatedInventoryMissingResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/missing${toQueryString(params)}`,
    paginatedInventoryMissingResponseSchema,
    "Eksik nüshalar yüklenemedi.",
  );
}

export function reconcileMarkLost(
  sessionId: string,
  copyIds: string[],
): Promise<InventoryReconcileResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/reconcile/mark-lost`,
    inventoryReconcileResponseSchema,
    "Seçilen nüshalar kayıp olarak işaretlenemedi.",
    {
      method: "POST",
      body: JSON.stringify({ copyIds }),
    },
  );
}

export function reconcileMoveToShelf(
  sessionId: string,
  input: { copyIds: string[]; targetShelfId?: string },
): Promise<InventoryReconcileResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/reconcile/move-to-shelf`,
    inventoryReconcileResponseSchema,
    "Seçilen nüshalar rafa taşınamadı.",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function reconcileRestoreFound(
  sessionId: string,
  copyIds: string[],
): Promise<InventoryReconcileResponse> {
  return requestJson(
    `${BASE}/${encodeURIComponent(sessionId)}/reconcile/restore-found`,
    inventoryReconcileResponseSchema,
    "Seçilen nüshalar geri alınamadı.",
    {
      method: "POST",
      body: JSON.stringify({ copyIds }),
    },
  );
}

export async function downloadInventorySessionPdf(
  sessionId: string,
): Promise<DownloadedFile> {
  const res = await authorizedFetch(
    `${BASE}/${encodeURIComponent(sessionId)}/report/pdf`,
    {
      method: "GET",
      headers: { Accept: "application/pdf" },
    },
  );
  if (!res.ok) {
    throw await extractError(res, "Envanter sayım PDF raporu indirilemedi.");
  }
  const blob = await res.blob();
  const filename = parseFilename(
    res.headers.get("content-disposition"),
    "envanter-sayim-raporu.pdf",
  );
  return { blob, filename };
}
