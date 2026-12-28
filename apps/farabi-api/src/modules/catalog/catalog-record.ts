import { and, eq, ne } from "drizzle-orm";
import { catalogRecords, schoolMaterials } from "../../db/index";
import { AppError } from "../../errors";
import type { DbOrTx } from "../inventory-helpers";

/**
 * Changes the bibliographic data of one school's title. A record that other titles use as well stays
 * as it is, and this title gets a changed copy of it. Call it in a transaction.
 */
export async function updateCatalogRecord(
  tx: DbOrTx,
  title: { schoolId: string; schoolMaterialId: string; catalogRecordId: string },
  patch: Partial<typeof catalogRecords.$inferInsert>,
): Promise<{ catalogRecordId: string; copyOnWrite: boolean }> {
  const { schoolId, schoolMaterialId, catalogRecordId } = title;
  const [otherTitle] = await tx
    .select({ id: schoolMaterials.id })
    .from(schoolMaterials)
    .where(
      and(
        eq(schoolMaterials.catalogRecordId, catalogRecordId),
        ne(schoolMaterials.id, schoolMaterialId),
      ),
    )
    .limit(1);
  if (!otherTitle) {
    await tx
      .update(catalogRecords)
      .set(patch)
      .where(eq(catalogRecords.id, catalogRecordId));
    return { catalogRecordId, copyOnWrite: false };
  }

  const [current] = await tx
    .select()
    .from(catalogRecords)
    .where(eq(catalogRecords.id, catalogRecordId))
    .limit(1);
  if (!current) {
    throw new AppError(404, "MATERIAL_NOT_FOUND", "Katalog kaydı bulunamadı.");
  }
  const [copy] = await tx
    .insert(catalogRecords)
    .values({ ...current, ...patch, id: undefined, createdAt: undefined })
    .returning({ id: catalogRecords.id });
  if (!copy) {
    throw new AppError(500, "MATERIAL_UPDATE_FAILED", "Katalog kaydı kopyalanamadı.");
  }
  await tx
    .update(schoolMaterials)
    .set({ catalogRecordId: copy.id })
    .where(
      and(
        eq(schoolMaterials.id, schoolMaterialId),
        eq(schoolMaterials.schoolId, schoolId),
      ),
    );
  return { catalogRecordId: copy.id, copyOnWrite: true };
}
