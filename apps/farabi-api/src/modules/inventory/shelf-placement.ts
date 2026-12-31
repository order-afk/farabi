import { and, count, eq, isNull } from "drizzle-orm";
import type { ShelfPlacementResponse } from "@farabi/shared";
import {
  catalogRecords,
  copies,
  libraryUnits,
  schoolMaterials,
  shelfLocations,
  type FarabiDatabase,
} from "../../db/index";
import { transactionWithDeadlockRetry } from "../../db/transaction";
import { AppError } from "../../errors";
import { writeAuditLog } from "../inventory-helpers";

/**
 * Puts the copy with this label on a shelf. Somebody is holding the book in front of that shelf, so
 * the copy also gets the unit of the shelf, whatever was recorded before.
 */
export async function placeCopyOnShelf(
  db: FarabiDatabase,
  actor: { schoolId: string; userId: string },
  shelfId: string,
  assetNumber: string,
): Promise<ShelfPlacementResponse> {
  const { schoolId } = actor;
  return transactionWithDeadlockRetry(db, async (tx) => {
    // The shelf can be neither deleted nor deactivated until the copy is on it.
    const [target] = await tx
      .select({
        code: shelfLocations.code,
        isActive: shelfLocations.isActive,
        unitId: libraryUnits.id,
        unitName: libraryUnits.name,
        unitIsActive: libraryUnits.isActive,
      })
      .from(shelfLocations)
      .innerJoin(
        libraryUnits,
        and(
          eq(libraryUnits.id, shelfLocations.libraryUnitId),
          eq(libraryUnits.schoolId, shelfLocations.schoolId),
        ),
      )
      .where(and(eq(shelfLocations.id, shelfId), eq(shelfLocations.schoolId, schoolId)))
      .for("share", { of: shelfLocations });
    if (!target) {
      throw new AppError(404, "SHELF_NOT_FOUND", "Raf okulunuzda bulunamadı.");
    }
    if (!target.isActive) {
      throw new AppError(422, "SHELF_INACTIVE", "Pasif durumdaki bir rafa kitap yerleştirilemez.");
    }
    if (!target.unitIsActive) {
      throw new AppError(
        422,
        "UNIT_INACTIVE",
        "Pasif durumdaki bir birimin rafına kitap yerleştirilemez.",
      );
    }

    const [copy] = await tx
      .select({
        id: copies.id,
        unitId: copies.unitId,
        shelfId: copies.shelfLocationId,
        loanStatus: copies.loanStatus,
        materialTitle: catalogRecords.title,
        deweyCode: catalogRecords.deweyCode,
      })
      .from(copies)
      .innerJoin(
        schoolMaterials,
        and(
          eq(schoolMaterials.id, copies.schoolMaterialId),
          eq(schoolMaterials.schoolId, copies.schoolId),
        ),
      )
      .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
      .where(
        and(
          eq(copies.schoolId, schoolId),
          eq(copies.assetNumber, assetNumber),
          isNull(copies.deletedAt),
        ),
      )
      .for("update", { of: copies });
    if (!copy) {
      throw new AppError(404, "COPY_NOT_FOUND", "Bu etiket numarasıyla kayıtlı kitap yok.");
    }

    const changesUnit = copy.unitId !== target.unitId;
    const alreadyThere = copy.shelfId === shelfId && !changesUnit;
    let previousShelfCode: string | null = null;

    if (!alreadyThere) {
      if (copy.shelfId) {
        const [previous] = await tx
          .select({ code: shelfLocations.code })
          .from(shelfLocations)
          .where(
            and(eq(shelfLocations.id, copy.shelfId), eq(shelfLocations.schoolId, schoolId)),
          );
        previousShelfCode = previous?.code ?? null;
      }
      await tx
        .update(copies)
        .set({ shelfLocationId: shelfId, unitId: target.unitId, updatedAt: new Date() })
        .where(and(eq(copies.id, copy.id), eq(copies.schoolId, schoolId)));
      await writeAuditLog(tx, {
        schoolId,
        actorUserId: actor.userId,
        action: "COPY_SHELVED",
        entityType: "copy",
        entityId: copy.id,
        metadataJson: {
          assetNumber,
          shelfId,
          shelfCode: target.code,
          previousShelfId: copy.shelfId,
          ...(changesUnit ? { previousUnitId: copy.unitId, unitId: target.unitId } : {}),
        },
      });
    }

    const [onShelf] = await tx
      .select({ total: count() })
      .from(copies)
      .where(
        and(
          eq(copies.schoolId, schoolId),
          eq(copies.shelfLocationId, shelfId),
          isNull(copies.deletedAt),
        ),
      );
    return {
      copyId: copy.id,
      assetNumber,
      materialTitle: copy.materialTitle,
      ...(copy.deweyCode ? { deweyCode: copy.deweyCode } : {}),
      loanStatus: copy.loanStatus,
      alreadyThere,
      previousShelfCode,
      newUnitName: changesUnit ? target.unitName : null,
      shelfCopyCount: onShelf?.total ?? 0,
    };
  });
}
