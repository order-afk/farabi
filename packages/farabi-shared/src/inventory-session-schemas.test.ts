import { describe, expect, it } from "vitest";
import {
  INVENTORY_SCAN_RESULT_LABELS_TR,
  INVENTORY_SESSION_STATUS_LABELS_TR,
  createInventorySessionSchema,
  listInventoryMissingQuerySchema,
  listInventoryScansQuerySchema,
  listInventorySessionsQuerySchema,
  reconcileMarkLostRequestSchema,
  reconcileMoveToShelfRequestSchema,
  reconcileRestoreFoundRequestSchema,
  recordInventoryScanSchema,
  updateInventorySessionSchema,
} from "./inventory-session-schemas";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("inventory-session-schemas", () => {
  it("provides Turkish labels for every session status and scan result", () => {
    expect(INVENTORY_SESSION_STATUS_LABELS_TR.in_progress).toBe("Devam Ediyor");
    expect(INVENTORY_SESSION_STATUS_LABELS_TR.paused).toBe("Duraklatıldı");
    expect(INVENTORY_SESSION_STATUS_LABELS_TR.completed).toBe("Tamamlandı");
    expect(INVENTORY_SESSION_STATUS_LABELS_TR.cancelled).toBe("İptal Edildi");

    expect(INVENTORY_SCAN_RESULT_LABELS_TR.found).toBe("Rafta Eşleşti");
    expect(INVENTORY_SCAN_RESULT_LABELS_TR.misplaced).toBe("Yanlış Raf");
    expect(INVENTORY_SCAN_RESULT_LABELS_TR.unexpected_status).toBe(
      "Beklenmeyen Durum",
    );
    expect(INVENTORY_SCAN_RESULT_LABELS_TR.unregistered).toBe("Kayıtsız Barkod");
    expect(INVENTORY_SCAN_RESULT_LABELS_TR.duplicate).toBe("Mükerrer Okutma");
  });

  it("validates session creation with whole-school, unit, or shelf scope", () => {
    expect(createInventorySessionSchema.parse({})).toEqual({});
    expect(
      createInventorySessionSchema.parse({
        title: "  2026 Yıl Sonu Sayımı  ",
        unitId: VALID_UUID,
        shelfLocationId: null,
      }),
    ).toEqual({
      title: "2026 Yıl Sonu Sayımı",
      unitId: VALID_UUID,
      shelfLocationId: null,
    });
    expect(
      createInventorySessionSchema.safeParse({ unitId: "not-a-uuid" }).success,
    ).toBe(false);
  });

  it("validates session lifecycle transitions", () => {
    for (const action of ["pause", "resume", "complete", "cancel"] as const) {
      expect(updateInventorySessionSchema.parse({ action })).toEqual({ action });
    }
    expect(
      updateInventorySessionSchema.safeParse({ action: "delete" }).success,
    ).toBe(false);
  });

  it("enforces server-side pagination limit <= 100", () => {
    expect(listInventorySessionsQuerySchema.parse({})).toMatchObject({
      page: 1,
      limit: 25,
    });
    expect(
      listInventorySessionsQuerySchema.safeParse({ limit: 101 }).success,
    ).toBe(false);
    expect(
      listInventoryScansQuerySchema.safeParse({ limit: 101 }).success,
    ).toBe(false);
    expect(
      listInventoryMissingQuerySchema.safeParse({ limit: 101 }).success,
    ).toBe(false);
  });

  it("validates scan payloads and reconciliation requests", () => {
    expect(recordInventoryScanSchema.parse({ code: "  FRB*000001 " })).toEqual({
      code: "FRB*000001",
    });
    expect(recordInventoryScanSchema.safeParse({ code: "   " }).success).toBe(
      false,
    );

    const deduped = reconcileMarkLostRequestSchema.parse({
      copyIds: [VALID_UUID, VALID_UUID],
    });
    expect(deduped.copyIds).toEqual([VALID_UUID]);

    expect(reconcileMarkLostRequestSchema.safeParse({ copyIds: [] }).success).toBe(
      false,
    );
    expect(
      reconcileMoveToShelfRequestSchema.parse({
        copyIds: [VALID_UUID],
        targetShelfId: VALID_UUID,
      }),
    ).toEqual({ copyIds: [VALID_UUID], targetShelfId: VALID_UUID });
    expect(
      reconcileRestoreFoundRequestSchema.parse({ copyIds: [VALID_UUID] }),
    ).toEqual({ copyIds: [VALID_UUID] });
  });
});
