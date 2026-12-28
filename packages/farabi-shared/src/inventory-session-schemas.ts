import { z } from "zod";
import {
  COPY_LOAN_STATUSES,
  INVENTORY_SCAN_RESULTS,
  INVENTORY_SESSION_STATUSES,
  type InventoryScanResult,
  type InventorySessionStatus,
} from "./constants";
import { paginatedMetaSchema } from "./inventory-schemas";
import { paginationQuerySchema } from "./schemas";

// ============================================================================
// Turkish User-Facing Labels
// ============================================================================

export const INVENTORY_SESSION_STATUS_LABELS_TR: Record<
  InventorySessionStatus,
  string
> = {
  in_progress: "Devam Ediyor",
  paused: "Duraklatıldı",
  completed: "Tamamlandı",
  cancelled: "İptal Edildi",
} as const;

export const INVENTORY_SCAN_RESULT_LABELS_TR: Record<
  InventoryScanResult,
  string
> = {
  found: "Rafta Eşleşti",
  misplaced: "Yanlış Raf",
  unexpected_status: "Beklenmeyen Durum",
  unregistered: "Kayıtsız Barkod",
  duplicate: "Mükerrer Okutma",
} as const;

// ============================================================================
// Summary & Session Schemas
// ============================================================================

export const inventorySessionSummarySchema = z.object({
  expectedCount: z.number().int().min(0),
  foundCount: z.number().int().min(0),
  missingCount: z.number().int().min(0),
  onLoanCount: z.number().int().min(0),
  misplacedCount: z.number().int().min(0),
  unexpectedStatusCount: z.number().int().min(0),
  unregisteredCount: z.number().int().min(0),
  duplicateCount: z.number().int().min(0),
  totalScanEvents: z.number().int().min(0),
});

export type InventorySessionSummary = z.infer<
  typeof inventorySessionSummarySchema
>;

export const createInventorySessionSchema = z.object({
  title: z
    .string({ error: "Sayım başlığı metin olmalıdır." })
    .trim()
    .max(160, "Sayım başlığı en fazla 160 karakter olabilir.")
    .optional(),
  unitId: z
    .string({ error: "Geçersiz kütüphane birimi kimliği." })
    .uuid("Geçersiz kütüphane birimi kimliği.")
    .nullable()
    .optional(),
  shelfLocationId: z
    .string({ error: "Geçersiz raf konumu kimliği." })
    .uuid("Geçersiz raf konumu kimliği.")
    .nullable()
    .optional(),
});

export type CreateInventorySessionInput = z.input<
  typeof createInventorySessionSchema
>;
export type CreateInventorySessionParsed = z.infer<
  typeof createInventorySessionSchema
>;

export const updateInventorySessionSchema = z.object({
  action: z.enum(["pause", "resume", "complete", "cancel"], {
    error: "Geçersiz oturum işlemi.",
  }),
});

export type UpdateInventorySessionInput = z.infer<
  typeof updateInventorySessionSchema
>;

export const listInventorySessionsQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum(INVENTORY_SESSION_STATUSES, {
      error: "Geçersiz sayım durumu filtresi.",
    })
    .optional(),
});

export type ListInventorySessionsQuery = z.infer<
  typeof listInventorySessionsQuerySchema
>;

export const inventorySessionDtoSchema = z.object({
  id: z.string().uuid(),
  title: z.string().nullable(),
  status: z.enum(INVENTORY_SESSION_STATUSES),
  unitId: z.string().uuid().nullable(),
  unitName: z.string().nullable(),
  shelfLocationId: z.string().uuid().nullable(),
  shelfCode: z.string().nullable(),
  shelfLabel: z.string().nullable(),
  scopeLabel: z.string(),
  startedByName: z.string(),
  completedByName: z.string().nullable(),
  startedAt: z.string(),
  pausedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  summary: inventorySessionSummarySchema,
});

export type InventorySessionDto = z.infer<typeof inventorySessionDtoSchema>;

export const paginatedInventorySessionsResponseSchema = z.object({
  items: z.array(inventorySessionDtoSchema),
  meta: paginatedMetaSchema,
});

export type PaginatedInventorySessionsResponse = z.infer<
  typeof paginatedInventorySessionsResponseSchema
>;

// ============================================================================
// Scans
// ============================================================================

export const recordInventoryScanSchema = z.object({
  code: z
    .string({ error: "Barkod kodu zorunludur." })
    .trim()
    .min(1, "Barkod kodu boş olamaz.")
    .max(200, "Barkod kodu en fazla 200 karakter olabilir."),
});

export type RecordInventoryScanInput = z.infer<
  typeof recordInventoryScanSchema
>;

export const inventoryScanItemDtoSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  copyId: z.string().uuid().nullable(),
  scannedCode: z.string(),
  result: z.enum(INVENTORY_SCAN_RESULTS),
  copyLoanStatusAtScan: z.enum(COPY_LOAN_STATUSES).nullable(),
  copyShelfCodeAtScan: z.string().nullable(),
  copyUnitNameAtScan: z.string().nullable(),
  materialTitle: z.string().nullable(),
  materialAuthor: z.string().nullable(),
  currentLoanStatus: z.enum(COPY_LOAN_STATUSES).nullable(),
  currentShelfCode: z.string().nullable(),
  currentUnitName: z.string().nullable(),
  isMisplaced: z.boolean(),
  scannedByName: z.string(),
  scannedAt: z.string(),
  feedbackMessage: z.string(),
});

export type InventoryScanItemDto = z.infer<typeof inventoryScanItemDtoSchema>;

export const recordInventoryScanResponseSchema = z.object({
  scan: inventoryScanItemDtoSchema,
  summary: inventorySessionSummarySchema,
});

export type RecordInventoryScanResponse = z.infer<
  typeof recordInventoryScanResponseSchema
>;

export const listInventoryScansQuerySchema = paginationQuerySchema.extend({
  result: z
    .enum(INVENTORY_SCAN_RESULTS, {
      error: "Geçersiz okutma sonucu filtresi.",
    })
    .optional(),
});

export type ListInventoryScansQuery = z.infer<
  typeof listInventoryScansQuerySchema
>;

export const paginatedInventoryScansResponseSchema = z.object({
  items: z.array(inventoryScanItemDtoSchema),
  meta: paginatedMetaSchema,
});

export type PaginatedInventoryScansResponse = z.infer<
  typeof paginatedInventoryScansResponseSchema
>;

// ============================================================================
// Missing (Unscanned) Copies
// ============================================================================

export const listInventoryMissingQuerySchema = paginationQuerySchema.extend({
  q: z
    .string()
    .trim()
    .max(200, "Arama metni en fazla 200 karakter olabilir.")
    .optional(),
});

export type ListInventoryMissingQuery = z.infer<
  typeof listInventoryMissingQuerySchema
>;

export const inventoryMissingCopyDtoSchema = z.object({
  copyId: z.string().uuid(),
  schoolMaterialId: z.string().uuid(),
  assetNumber: z.string(),
  materialTitle: z.string(),
  materialAuthor: z.string().nullable(),
  unitName: z.string(),
  shelfCode: z.string().nullable(),
  shelfLabel: z.string().nullable(),
  loanStatus: z.enum(COPY_LOAN_STATUSES),
});

export type InventoryMissingCopyDto = z.infer<
  typeof inventoryMissingCopyDtoSchema
>;

export const paginatedInventoryMissingResponseSchema = z.object({
  items: z.array(inventoryMissingCopyDtoSchema),
  meta: paginatedMetaSchema,
});

export type PaginatedInventoryMissingResponse = z.infer<
  typeof paginatedInventoryMissingResponseSchema
>;

// ============================================================================
// Explicit Staff-Confirmed Reconciliation
// ============================================================================

const reconcileCopyIdsSchema = z
  .array(z.string().uuid("Geçersiz nüsha kimliği."))
  .min(1, "En az bir nüsha seçin.")
  .max(100, "Tek seferde en fazla 100 nüsha güncellenebilir.")
  .transform((ids) => [...new Set(ids)]);

export const reconcileMarkLostRequestSchema = z.object({
  copyIds: reconcileCopyIdsSchema,
});

export type ReconcileMarkLostRequest = z.input<
  typeof reconcileMarkLostRequestSchema
>;

export const reconcileMoveToShelfRequestSchema = z.object({
  copyIds: reconcileCopyIdsSchema,
  targetShelfId: z
    .string({ error: "Geçersiz hedef raf kimliği." })
    .uuid("Geçersiz hedef raf kimliği.")
    .optional(),
});

export type ReconcileMoveToShelfRequest = z.input<
  typeof reconcileMoveToShelfRequestSchema
>;

export const reconcileRestoreFoundRequestSchema = z.object({
  copyIds: reconcileCopyIdsSchema,
});

export type ReconcileRestoreFoundRequest = z.input<
  typeof reconcileRestoreFoundRequestSchema
>;

export const inventoryReconcileSkippedItemSchema = z.object({
  copyId: z.string().uuid(),
  assetNumber: z.string().nullable(),
  reason: z.string(),
});

export type InventoryReconcileSkippedItem = z.infer<
  typeof inventoryReconcileSkippedItemSchema
>;

export const inventoryReconcileResponseSchema = z.object({
  updatedIds: z.array(z.string().uuid()),
  skipped: z.array(inventoryReconcileSkippedItemSchema),
  summary: inventorySessionSummarySchema,
});

export type InventoryReconcileResponse = z.infer<
  typeof inventoryReconcileResponseSchema
>;
