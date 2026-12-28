import { inArray } from "drizzle-orm";
import {
  auditLogs,
  catalogRecords,
  copies,
  damageReports,
  inventoryScans,
  inventorySessions,
  libraryCards,
  libraryUnits,
  loans,
  memberships,
  readingEntries,
  reservations,
  schoolMaterials,
  schools,
  students,
  users,
  type FarabiDatabase,
} from "./index";

/**
 * Removes the schools a test file created, with their members and titles. The E2E suite runs on the same
 * database afterwards, and a school left behind shows up on its login page.
 * Only for schools whose members and catalog records no other school uses.
 */
export async function deleteTestSchools(
  db: FarabiDatabase,
  schoolIds: string[],
): Promise<void> {
  // An id is still empty when the setup failed before creating the school.
  const ids = schoolIds.filter(Boolean);
  if (ids.length === 0) return;

  await db.transaction(async (tx) => {
    const members = await tx
      .select({ id: memberships.userId })
      .from(memberships)
      .where(inArray(memberships.schoolId, ids));
    const titles = await tx
      .select({ id: schoolMaterials.catalogRecordId })
      .from(schoolMaterials)
      .where(inArray(schoolMaterials.schoolId, ids));

    // Children first; the tables not listed here are deleted along with the school.
    for (const table of [
      auditLogs,
      readingEntries,
      damageReports,
      inventoryScans,
      inventorySessions,
      reservations,
      loans,
      copies,
      schoolMaterials,
      libraryUnits,
      libraryCards,
      students,
      memberships,
    ]) {
      await tx.delete(table).where(inArray(table.schoolId, ids));
    }
    await tx.delete(schools).where(inArray(schools.id, ids));
    await tx.delete(users).where(
      inArray(
        users.id,
        members.map((member) => member.id),
      ),
    );
    await tx.delete(catalogRecords).where(
      inArray(
        catalogRecords.id,
        titles.map((title) => title.id),
      ),
    );
  });
}
