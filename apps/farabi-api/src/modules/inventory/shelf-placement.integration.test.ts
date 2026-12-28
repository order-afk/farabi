import { randomUUID } from "node:crypto";
import { shelfPlacementResponseSchema, type UserRole } from "@farabi/shared";
import { and, eq, inArray, like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  copies,
  createDbClient,
  libraryUnits,
  memberships,
  schoolMaterials,
  schools,
  shelfLocations,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { deleteTestSchools } from "../../db/school-cleanup.test-util";
import { hashPassword } from "../auth/crypto";
import { loginStudentByCard } from "../auth/student-login.test-util";

const PASSWORD = "ShelfBulkTestPassword!2026";

interface School {
  id: string;
  code: string;
  unitId: string;
  materialId: string;
}

describe("Putting scanned copies on a shelf (PostgreSQL 16)", () => {
  let app: FastifyInstance;
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let passwordHash = "";
  let own: School;
  let other: School;
  let secondUnitId = "";
  let token = "";
  const suffix = randomUUID().slice(0, 8).toUpperCase();

  async function createSchool(name: string): Promise<School> {
    const code = `PLC-${name}-${suffix}`;
    const [school] = await db
      .insert(schools)
      .values({
        code,
        name: `Sentetik Toplu Raf ${name}`,
        city: "Düzce",
        district: "Merkez",
        kioskEnabled: true,
      })
      .returning();
    const [unit] = await db
      .insert(libraryUnits)
      .values({ schoolId: school!.id, name: "Ana Kütüphane" })
      .returning();
    const [record] = await db
      .insert(catalogRecords)
      .values({ title: `Sentetik Toplu Raf Kitabı ${name} ${suffix}` })
      .returning();
    const [material] = await db
      .insert(schoolMaterials)
      .values({ schoolId: school!.id, catalogRecordId: record!.id })
      .returning();
    return { id: school!.id, code, unitId: unit!.id, materialId: material!.id };
  }

  async function login(role: UserRole): Promise<string> {
    const username = `plc_${role}_${suffix}`.toLowerCase();
    const [user] = await db
      .insert(users)
      .values({ username, passwordHash, fullName: "Sentetik Personel" })
      .returning();
    await db
      .insert(memberships)
      .values({ schoolId: own.id, userId: user!.id, role });
    if (role === "student") {
      return (
        await loginStudentByCard(app, db, {
          schoolId: own.id,
          schoolCode: own.code,
          userId: user!.id,
          ensureStudentRow: true,
        })
      ).accessToken;
    }
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { schoolCode: own.code, username, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    return res.json<{ accessToken: string }>().accessToken;
  }

  async function addShelf(
    code: string,
    values: Partial<typeof shelfLocations.$inferInsert> = {},
  ): Promise<string> {
    const [shelf] = await db
      .insert(shelfLocations)
      .values({ schoolId: own.id, libraryUnitId: own.unitId, code, ...values })
      .returning();
    return shelf!.id;
  }

  async function addCopy(
    shelfLocationId: string | null,
    values: Partial<typeof copies.$inferInsert> = {},
  ): Promise<string> {
    const [copy] = await db
      .insert(copies)
      .values({
        schoolId: own.id,
        unitId: own.unitId,
        schoolMaterialId: own.materialId,
        assetNumber: `PLC-${randomUUID().slice(0, 12).toUpperCase()}`,
        shelfLocationId,
        ...values,
      })
      .returning();
    return copy!.id;
  }

  const request = (
    method: "POST" | "PATCH",
    url: string,
    payload: object,
    asToken = token,
  ) =>
    app.inject({
      method,
      url,
      payload,
      headers: { authorization: `Bearer ${asToken}` },
    });

  const place = (shelfId: string, code: string, asToken = token) =>
    request("POST", `/api/v1/inventory/shelves/${shelfId}/copies`, { code }, asToken);

  async function placed(shelfId: string, code: string) {
    const res = await place(shelfId, code);
    expect(res.statusCode, res.body).toBe(200);
    return shelfPlacementResponseSchema.parse(res.json());
  }

  const copy = async (id: string) =>
    (await db.select().from(copies).where(eq(copies.id, id)))[0];
  const logs = () =>
    db
      .select({ action: auditLogs.action, metadata: auditLogs.metadataJson })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.schoolId, own.id), like(auditLogs.action, "COPY_%")),
      )
      .orderBy(auditLogs.createdAt);

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL!;
    ({ db, pool } = createDbClient(databaseUrl));
    app = await buildApp({
      db,
      config: loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: "test-jwt-access-secret-minimum-32-characters!!",
        JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
        CORS_ORIGINS: "http://localhost:5173",
        API_PORT: "3000",
      }),
    });
    await app.ready();
    passwordHash = await hashPassword(PASSWORD);
    own = await createSchool("A");
    other = await createSchool("B");
    const [second] = await db
      .insert(libraryUnits)
      .values({ schoolId: own.id, name: "Depo" })
      .returning();
    secondUnitId = second!.id;
    token = await login("librarian");
  });

  beforeEach(async () => {
    const both = [own.id, other.id];
    await db.delete(copies).where(inArray(copies.schoolId, both));
    await db.delete(shelfLocations).where(inArray(shelfLocations.schoolId, both));
    await db
      .delete(auditLogs)
      .where(and(eq(auditLogs.schoolId, own.id), like(auditLogs.action, "COPY_%")));
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, [own?.id, other?.id]);
    } finally {
      await pool.end();
    }
  });

  it("puts a copy without a shelf on the scanned one, whatever the scanner adds", async () => {
    const id = await addShelf("A1");
    await addCopy(id);
    const copyId = await addCopy(null, { assetNumber: `PLC-ONE-${suffix}` });
    expect(await placed(id, ` plc-one-${suffix.toLowerCase()}\r`)).toEqual({
      copyId,
      assetNumber: `PLC-ONE-${suffix}`,
      materialTitle: `Sentetik Toplu Raf Kitabı A ${suffix}`,
      loanStatus: "available",
      alreadyThere: false,
      previousShelfCode: null,
      newUnitName: null,
      shelfCopyCount: 2,
    });
    expect((await copy(copyId))?.shelfLocationId).toBe(id);
    expect(await logs()).toEqual([
      {
        action: "COPY_SHELVED",
        metadata: {
          assetNumber: `PLC-ONE-${suffix}`,
          shelfId: id,
          shelfCode: "A1",
          previousShelfId: null,
        },
      },
    ]);

    // Scanned again by mistake: nothing changes and nothing is logged.
    expect(await placed(id, `PLC-ONE-${suffix}`)).toMatchObject({
      alreadyThere: true,
      shelfCopyCount: 2,
    });
    expect(await logs()).toHaveLength(1);
  });

  it("takes a copy off its old shelf and into the unit of the new one, but keeps its loan", async () => {
    const old = await addShelf("A1");
    const id = await addShelf("B1", { libraryUnitId: secondUnitId });
    const copyId = await addCopy(old, {
      assetNumber: `PLC-MOVE-${suffix}`,
      loanStatus: "loaned",
    });
    expect(await placed(id, `PLC-MOVE-${suffix}`)).toMatchObject({
      alreadyThere: false,
      previousShelfCode: "A1",
      newUnitName: "Depo",
      loanStatus: "loaned",
      shelfCopyCount: 1,
    });
    expect(await copy(copyId)).toMatchObject({
      shelfLocationId: id,
      unitId: secondUnitId,
      loanStatus: "loaned",
    });
  });

  it("does not find archived copies or those of another school", async () => {
    const id = await addShelf("A1");
    const archived = await addCopy(null, {
      assetNumber: `PLC-OLD-${suffix}`,
      deletedAt: new Date(),
    });
    const foreign = await addCopy(null, {
      schoolId: other.id,
      unitId: other.unitId,
      schoolMaterialId: other.materialId,
      assetNumber: `PLC-FOREIGN-${suffix}`,
    });
    for (const code of [`PLC-OLD-${suffix}`, `PLC-FOREIGN-${suffix}`, "PLC-YOK"]) {
      const res = await place(id, code);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: "COPY_NOT_FOUND" } });
    }
    for (const copyId of [archived, foreign]) {
      expect((await copy(copyId))?.shelfLocationId).toBeNull();
    }
    expect(await logs()).toEqual([]);
  });

  it("refuses codes that are not on a book label, without repeating them", async () => {
    const id = await addShelf("A1");
    for (const code of [
      "9789750719387",
      "STD123456789012",
      "frb_card_synthetic_pilot_card_0001_alfa",
      "11111111111",
      "",
    ]) {
      const res = await place(id, code);
      expect(res.statusCode, code).toBe(400);
      if (code) expect(res.body).not.toContain(code);
    }
  });

  it("refuses shelves that are inactive, in an inactive unit, unknown or of another school", async () => {
    const assetNumber = `PLC-STAY-${suffix}`;
    const copyId = await addCopy(null, { assetNumber });
    const [closed] = await db
      .insert(libraryUnits)
      .values({ schoolId: own.id, name: "Kapalı", isActive: false })
      .returning();
    for (const [shelfId, status, code] of [
      [await addShelf("A1", { isActive: false }), 422, "SHELF_INACTIVE"],
      [await addShelf("A1", { libraryUnitId: closed!.id }), 422, "UNIT_INACTIVE"],
      [
        await addShelf("A1", { schoolId: other.id, libraryUnitId: other.unitId }),
        404,
        "SHELF_NOT_FOUND",
      ],
      [randomUUID(), 404, "SHELF_NOT_FOUND"],
    ] as const) {
      const res = await place(shelfId, assetNumber);
      expect(res.statusCode, code).toBe(status);
      expect(res.json()).toMatchObject({ error: { code } });
    }
    expect((await copy(copyId))?.shelfLocationId).toBeNull();
  });

  it("counts the copies that still need a shelf", async () => {
    const id = await addShelf("A1");
    await addCopy(id);
    await addCopy(null, { assetNumber: `PLC-LEFT-${suffix}` });
    await addCopy(null, { loanStatus: "loaned" });
    await addCopy(null, { loanStatus: "lost" });
    await addCopy(null, { loanStatus: "withdrawn" });
    await addCopy(null, { deletedAt: new Date() });
    await addCopy(null, {
      schoolId: other.id,
      unitId: other.unitId,
      schoolMaterialId: other.materialId,
    });
    const unshelved = async () => {
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/inventory/shelves",
        headers: { authorization: `Bearer ${token}` },
      });
      return res.json<{ unshelvedCopyCount: number }>().unshelvedCopyCount;
    };
    expect(await unshelved()).toBe(2);
    await placed(id, `PLC-LEFT-${suffix}`);
    expect(await unshelved()).toBe(1);
  });

  it("is open to school admins and closed to duty students, teachers and students", async () => {
    const id = await addShelf("A1");
    const assetNumber = `PLC-ROLE-${suffix}`;
    const copyId = await addCopy(null, { assetNumber });
    for (const role of ["student_assistant", "teacher", "student"] as const) {
      expect((await place(id, assetNumber, await login(role))).statusCode, role).toBe(403);
    }
    expect((await copy(copyId))?.shelfLocationId).toBeNull();
    const res = await place(id, assetNumber, await login("school_admin"));
    expect(res.statusCode).toBe(200);
  });
});
