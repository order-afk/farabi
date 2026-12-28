import { z } from "zod";
import { isValidAssetCode } from "./barcode";
import { reservationDtoSchema } from "./circulation-schemas";
import {
  COPY_CONDITIONS,
  COPY_LOAN_STATUSES,
  DAMAGE_REPORT_STATUSES,
  DAMAGE_SEVERITIES,
  DAMAGE_TYPES,
  type DamageReportStatus,
  type DamageSeverity,
  type DamageType,
} from "./constants";
import { paginatedMetaSchema } from "./inventory-schemas";
import { containsPersonalNumber } from "./personal-number";
import { paginationQuerySchema } from "./schemas";

// ============================================================================
// Turkish User-Facing Labels
// ============================================================================

export const DAMAGE_REPORT_STATUS_LABELS_TR: Record<DamageReportStatus, string> =
  {
    open: "Açık",
    under_repair: "Onarımda",
    repaired: "Onarıldı",
    withdrawn: "Ayıklandı",
  } as const;

export const DAMAGE_SEVERITY_LABELS_TR: Record<DamageSeverity, string> = {
  minor: "Hafif",
  moderate: "Orta",
  severe: "Ağır",
} as const;

export const DAMAGE_TYPE_LABELS_TR: Record<DamageType, string> = {
  torn_pages: "Yırtık Sayfa",
  water_damage: "Sıvı / Su Hasarı",
  spine_binding: "Sırt / Cilt Hasarı",
  cover_damage: "Kapak Hasarı",
  missing_pages: "Eksik Sayfa",
  writing_marks: "Yazı / Karalama",
  other: "Diğer",
} as const;

export const DAMAGE_NOTE_MIN_LENGTH = 3;
export const DAMAGE_NOTE_MAX_LENGTH = 1000;

export const DAMAGE_REPORT_INITIAL_STATUSES = ["open", "under_repair"] as const;
export type DamageReportInitialStatus =
  (typeof DAMAGE_REPORT_INITIAL_STATUSES)[number];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function preprocessOptionalTrimmedString(value: unknown): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  }
  return value;
}

const optionalAssetNumberSchema = z
  .preprocess(
    preprocessOptionalTrimmedString,
    z.string({ error: "Demirbaş numarası metin olmalıdır." }).optional(),
  )
  .transform((val, ctx) => {
    if (val === undefined) {
      return undefined;
    }
    if (/\s/.test(val) || !isValidAssetCode(val)) {
      ctx.addIssue({
        code: "custom",
        message:
          "Demirbaş numarası geçerli bir demirbaş barkodu olmalıdır (1-32 karakter, harf/rakam/tek tire; ISBN veya kart kodu olamaz).",
      });
      return z.NEVER;
    }
    return val.toUpperCase();
  });

const damageTextSchema = (fieldLabel: string) =>
  z
    .string({ error: `${fieldLabel} metin olmalıdır.` })
    .trim()
    .min(
      DAMAGE_NOTE_MIN_LENGTH,
      `${fieldLabel} en az ${DAMAGE_NOTE_MIN_LENGTH} karakter olmalıdır.`,
    )
    .max(
      DAMAGE_NOTE_MAX_LENGTH,
      `${fieldLabel} en fazla ${DAMAGE_NOTE_MAX_LENGTH} karakter olabilir.`,
    )
    .refine(
      (value) => !containsPersonalNumber(value),
      `${fieldLabel} alanına T.C. kimlik numarası veya telefon numarası yazılamaz.`,
    );

const optionalDamageTextSchema = (fieldLabel: string) =>
  z.preprocess(
    preprocessOptionalTrimmedString,
    damageTextSchema(fieldLabel).optional(),
  );

const optionalDateFilterSchema = z.preprocess(
  preprocessOptionalTrimmedString,
  z
    .string({ error: "Tarih filtresi metin olmalıdır." })
    .refine(isValidCalendarDate, "Tarih YYYY-AA-GG biçiminde geçerli bir gün olmalıdır.")
    .optional(),
);

// ============================================================================
// Request Schemas
// ============================================================================

export const createDamageReportSchema = z
  .object({
    copyId: z.preprocess(
      preprocessOptionalTrimmedString,
      z.string().uuid("Geçersiz nüsha kimliği.").optional(),
    ),
    assetNumber: optionalAssetNumberSchema,
    severity: z.enum(DAMAGE_SEVERITIES, {
      error: "Geçersiz hasar derecesi seçildi.",
    }),
    damageType: z
      .enum(DAMAGE_TYPES, { error: "Geçersiz hasar türü seçildi." })
      .default("other"),
    initialStatus: z
      .enum(DAMAGE_REPORT_INITIAL_STATUSES, {
        error: "Başlangıç durumu 'Açık' veya 'Onarımda' olmalıdır.",
      })
      .default("open"),
    description: damageTextSchema("Hasar açıklaması"),
  })
  .superRefine((data, ctx) => {
    const identifiers = [data.copyId, data.assetNumber].filter(
      (value) => value !== undefined,
    );
    if (identifiers.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["assetNumber"],
        message: "Nüsha kimliği veya demirbaş numarası belirtilmelidir.",
      });
    } else if (identifiers.length > 1) {
      ctx.addIssue({
        code: "custom",
        path: ["assetNumber"],
        message:
          "Nüsha seçimi için yalnızca tek bir tanımlayıcı (copyId veya assetNumber) gönderilmelidir.",
      });
    }
  });

export type CreateDamageReportInput = z.input<typeof createDamageReportSchema>;
export type CreateDamageReportParsed = z.infer<typeof createDamageReportSchema>;

export const updateDamageReportSchema = z
  .object({
    status: z
      .enum(DAMAGE_REPORT_STATUSES, { error: "Geçersiz hasar kaydı durumu." })
      .optional(),
    severity: z
      .enum(DAMAGE_SEVERITIES, { error: "Geçersiz hasar derecesi seçildi." })
      .optional(),
    damageType: z
      .enum(DAMAGE_TYPES, { error: "Geçersiz hasar türü seçildi." })
      .optional(),
    description: optionalDamageTextSchema("Hasar açıklaması"),
    resolutionNotes: optionalDamageTextSchema("Çözüm / işlem notu"),
  })
  .superRefine((data, ctx) => {
    const hasAnyField =
      data.status !== undefined ||
      data.severity !== undefined ||
      data.damageType !== undefined ||
      data.description !== undefined ||
      data.resolutionNotes !== undefined;

    if (!hasAnyField) {
      ctx.addIssue({
        code: "custom",
        message: "Güncellenecek en az bir alan belirtilmelidir.",
      });
      return;
    }

    if (
      (data.status === "repaired" || data.status === "withdrawn") &&
      !data.resolutionNotes
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["resolutionNotes"],
        message:
          "Kaydı 'Onarıldı' veya 'Ayıklandı' olarak kapatırken işlem/çözüm notu yazmak zorunludur.",
      });
    }
  });

export type UpdateDamageReportInput = z.input<typeof updateDamageReportSchema>;
export type UpdateDamageReportParsed = z.infer<typeof updateDamageReportSchema>;

export const listDamageReportsQuerySchema = paginationQuerySchema
  .extend({
    status: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_REPORT_STATUSES, {
          error: "Geçersiz hasar durumu filtresi.",
        })
        .optional(),
    ),
    severity: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_SEVERITIES, { error: "Geçersiz hasar derecesi filtresi." })
        .optional(),
    ),
    damageType: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_TYPES, { error: "Geçersiz hasar türü filtresi." })
        .optional(),
    ),
    copyId: z.preprocess(
      preprocessOptionalTrimmedString,
      z.string().uuid("Geçersiz nüsha kimliği.").optional(),
    ),
    q: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .string({ error: "Arama metni metin olmalıdır." })
        .max(200, "Arama metni en fazla 200 karakter olabilir.")
        .optional(),
    ),
    fromDate: optionalDateFilterSchema,
    toDate: optionalDateFilterSchema,
  })
  .superRefine((data, ctx) => {
    if (data.fromDate && data.toDate && data.fromDate > data.toDate) {
      ctx.addIssue({
        code: "custom",
        path: ["toDate"],
        message: "Bitiş tarihi başlangıç tarihinden önce olamaz.",
      });
    }
  });

export type ListDamageReportsQuery = z.infer<
  typeof listDamageReportsQuerySchema
>;

export const damageReportsPdfQuerySchema = z
  .object({
    status: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_REPORT_STATUSES, {
          error: "Geçersiz hasar durumu filtresi.",
        })
        .optional(),
    ),
    severity: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_SEVERITIES, { error: "Geçersiz hasar derecesi filtresi." })
        .optional(),
    ),
    damageType: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .enum(DAMAGE_TYPES, { error: "Geçersiz hasar türü filtresi." })
        .optional(),
    ),
    q: z.preprocess(
      preprocessOptionalTrimmedString,
      z
        .string({ error: "Arama metni metin olmalıdır." })
        .max(200, "Arama metni en fazla 200 karakter olabilir.")
        .optional(),
    ),
    fromDate: optionalDateFilterSchema,
    toDate: optionalDateFilterSchema,
  })
  .superRefine((data, ctx) => {
    if (data.fromDate && data.toDate && data.fromDate > data.toDate) {
      ctx.addIssue({
        code: "custom",
        path: ["toDate"],
        message: "Bitiş tarihi başlangıç tarihinden önce olamaz.",
      });
    }
  });

export type DamageReportsPdfQuery = z.infer<typeof damageReportsPdfQuerySchema>;

// ============================================================================
// Response DTO Schemas
// ============================================================================

export const damageReportSummarySchema = z.object({
  totalCount: z.number().int().min(0),
  openCount: z.number().int().min(0),
  underRepairCount: z.number().int().min(0),
  repairedCount: z.number().int().min(0),
  withdrawnCount: z.number().int().min(0),
});

export type DamageReportSummary = z.infer<typeof damageReportSummarySchema>;

export const damageReportDtoSchema = z.object({
  id: z.string().uuid(),
  copyId: z.string().uuid(),
  schoolMaterialId: z.string().uuid(),
  assetNumber: z.string(),
  materialTitle: z.string(),
  materialAuthor: z.string().nullable(),
  materialIsbn: z.string().nullable(),
  unitName: z.string(),
  shelfCode: z.string().nullable(),
  copyLoanStatus: z.enum(COPY_LOAN_STATUSES),
  copyCondition: z.enum(COPY_CONDITIONS),
  copyDeletedAt: z.string().nullable(),
  severity: z.enum(DAMAGE_SEVERITIES),
  damageType: z.enum(DAMAGE_TYPES),
  status: z.enum(DAMAGE_REPORT_STATUSES),
  description: z.string(),
  resolutionNotes: z.string().nullable(),
  reportedByName: z.string(),
  resolvedByName: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  resolvedAt: z.string().nullable(),
});

export type DamageReportDto = z.infer<typeof damageReportDtoSchema>;

export const damageReportMutationResponseSchema = z.object({
  report: damageReportDtoSchema,
  promotedReservation: reservationDtoSchema.nullable(),
});

export type DamageReportMutationResponse = z.infer<
  typeof damageReportMutationResponseSchema
>;

export const paginatedDamageReportsResponseSchema = z.object({
  items: z.array(damageReportDtoSchema),
  meta: paginatedMetaSchema,
  summary: damageReportSummarySchema,
});

export type PaginatedDamageReportsResponse = z.infer<
  typeof paginatedDamageReportsResponseSchema
>;
