import { describe, expect, it } from "vitest";
import {
  DAMAGE_REPORT_STATUS_LABELS_TR,
  DAMAGE_SEVERITY_LABELS_TR,
  DAMAGE_TYPE_LABELS_TR,
  createDamageReportSchema,
  damageReportsPdfQuerySchema,
  listDamageReportsQuerySchema,
  updateDamageReportSchema,
} from "./damage-report-schemas";
import { AUDIT_ACTION_LABELS_TR } from "./reports-schemas";

describe("damage-report-schemas", () => {
  it("provides Turkish labels for every status, severity, damage type, and audit action", () => {
    expect(DAMAGE_REPORT_STATUS_LABELS_TR).toEqual({
      open: "Açık",
      under_repair: "Onarımda",
      repaired: "Onarıldı",
      withdrawn: "Ayıklandı",
    });
    expect(DAMAGE_SEVERITY_LABELS_TR).toEqual({
      minor: "Hafif",
      moderate: "Orta",
      severe: "Ağır",
    });
    expect(DAMAGE_TYPE_LABELS_TR.water_damage).toBe("Sıvı / Su Hasarı");
    expect(DAMAGE_TYPE_LABELS_TR.spine_binding).toBe("Sırt / Cilt Hasarı");

    for (const action of [
      "DAMAGE_REPORT_CREATED",
      "DAMAGE_REPORT_UPDATED",
      "DAMAGE_REPORT_RESOLVED",
      "DAMAGE_REPORT_PDF_EXPORTED",
    ]) {
      expect(AUDIT_ACTION_LABELS_TR[action], action).toBeTruthy();
    }
  });

  it("validates createDamageReportSchema with normalized assetNumber or copyId", () => {
    const byAsset = createDamageReportSchema.parse({
      assetNumber: " frb-2026-0001 ",
      severity: "moderate",
      damageType: "spine_binding",
      description: "Kitabın sırt kısmı ayrılmış, ciltleme gerekiyor.",
    });
    expect(byAsset.assetNumber).toBe("FRB-2026-0001");
    expect(byAsset.initialStatus).toBe("open");
    expect(byAsset.damageType).toBe("spine_binding");

    const byId = createDamageReportSchema.parse({
      copyId: "11111111-1111-4111-8111-111111111111",
      severity: "severe",
      initialStatus: "under_repair",
      description: "Arka kapak tamamen kopmuş.",
    });
    expect(byId.copyId).toBe("11111111-1111-4111-8111-111111111111");
    expect(byId.damageType).toBe("other");
    expect(byId.initialStatus).toBe("under_repair");
  });

  it("rejects createDamageReportSchema when identifier is missing, duplicated, or description contains 11 digits", () => {
    expect(
      createDamageReportSchema.safeParse({
        severity: "minor",
        description: "Küçük yırtık var.",
      }).success,
    ).toBe(false);

    expect(
      createDamageReportSchema.safeParse({
        copyId: "11111111-1111-4111-8111-111111111111",
        assetNumber: "FRB-001",
        severity: "minor",
        description: "Küçük yırtık var.",
      }).success,
    ).toBe(false);

    const elevenDigitSample = "12345" + "678901";
    const kvkkBlocked = createDamageReportSchema.safeParse({
      assetNumber: "FRB-001",
      severity: "minor",
      description: `Not içinde ${elevenDigitSample} numarası var.`,
    });
    expect(kvkkBlocked.success).toBe(false);
  });

  it("requires resolutionNotes when resolving as repaired or withdrawn, and enforces KVKK guard", () => {
    expect(
      updateDamageReportSchema.safeParse({
        status: "repaired",
      }).success,
    ).toBe(false);

    expect(
      updateDamageReportSchema.safeParse({
        status: "withdrawn",
        resolutionNotes: "  ",
      }).success,
    ).toBe(false);

    expect(
      updateDamageReportSchema.safeParse({
        status: "under_repair",
      }).success,
    ).toBe(true);

    const resolved = updateDamageReportSchema.parse({
      status: "repaired",
      resolutionNotes: "Sırt kısmı yeniden ciltlendi, kullanıma uygun.",
    });
    expect(resolved.status).toBe("repaired");
    expect(resolved.resolutionNotes).toBe(
      "Sırt kısmı yeniden ciltlendi, kullanıma uygun.",
    );

    const elevenDigitSample = "0532" + "1234567";
    expect(
      updateDamageReportSchema.safeParse({
        status: "withdrawn",
        resolutionNotes: `İletişim ${elevenDigitSample} üzerinden bildirildi.`,
      }).success,
    ).toBe(false);
  });

  it("validates list and PDF query filters including date range order and pagination cap", () => {
    const parsed = listDamageReportsQuerySchema.parse({
      page: "2",
      limit: "25",
      status: "open",
      severity: "severe",
      damageType: "water_damage",
      fromDate: "2026-01-01",
      toDate: "2026-12-31",
      q: "Çalıkuşu",
    });
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(25);
    expect(parsed.status).toBe("open");

    expect(
      listDamageReportsQuerySchema.safeParse({
        limit: "101",
      }).success,
    ).toBe(false);

    expect(
      listDamageReportsQuerySchema.safeParse({
        fromDate: "2026-12-31",
        toDate: "2026-01-01",
      }).success,
    ).toBe(false);

    expect(
      damageReportsPdfQuerySchema.safeParse({
        fromDate: "2026-02-30",
      }).success,
    ).toBe(false);
  });
});
