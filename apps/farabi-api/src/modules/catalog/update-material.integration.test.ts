import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserRole } from "@farabi/shared";
import { buildApp } from "../../app";
import { loadConfig } from "../../config";
import {
  auditLogs,
  catalogRecords,
  createDbClient,
  memberships,
  schoolMaterials,
  schools,
  users,
  type FarabiDatabase,
} from "../../db/index";
import { deleteTestSchools } from "../../db/school-cleanup.test-util";
import { signAccessToken } from "../auth/crypto";

const ACCESS_SECRET = "test-jwt-access-secret-minimum-32-characters!!";

describe("Correcting a title (PostgreSQL 16)", () => {
  let db: FarabiDatabase;
  let pool: pg.Pool;
  let app: FastifyInstance;
  const schoolIds: string[] = [];

  async function createSchool() {
    const suffix = randomUUID().slice(0, 8);
    const [school] = await db
      .insert(schools)
      .values({ code: `DZL-${suffix}`, name: "Sentetik Okul", city: "Düzce", district: "Merkez" })
      .returning({ id: schools.id });
    schoolIds.push(school!.id);
    return school!.id;
  }

  async function tokenFor(schoolId: string, role: UserRole) {
    const [user] = await db
      .insert(users)
      .values({
        username: `dzl.${randomUUID().slice(0, 8)}`,
        passwordHash: "sentetik-kullanilmayan-ozet",
        fullName: "Sentetik Kullanıcı",
      })
      .returning({ id: users.id });
    await db.insert(memberships).values({ schoolId, userId: user!.id, role });
    return signAccessToken({ userId: user!.id, schoolId, role }, ACCESS_SECRET);
  }

  async function insertTitle(schoolId: string, catalogRecordId?: string) {
    let recordId = catalogRecordId;
    if (!recordId) {
      const [record] = await db
        .insert(catalogRecords)
        .values({ title: "Sentetik Kitab", author: "TÜM YAZARLAR", publicationYear: 2011 })
        .returning({ id: catalogRecords.id });
      recordId = record!.id;
    }
    const [material] = await db
      .insert(schoolMaterials)
      .values({ schoolId, catalogRecordId: recordId })
      .returning({ id: schoolMaterials.id });
    return { id: material!.id, catalogRecordId: recordId };
  }

  const update = (token: string, id: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "PATCH",
      url: `/api/v1/materials/${id}`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });

  const recordOf = async (materialId: string) => {
    const [row] = await db
      .select({ title: catalogRecords.title, author: catalogRecords.author })
      .from(schoolMaterials)
      .innerJoin(catalogRecords, eq(catalogRecords.id, schoolMaterials.catalogRecordId))
      .where(eq(schoolMaterials.id, materialId));
    return row;
  };

  beforeAll(async () => {
    ({ db, pool } = createDbClient());
    app = await buildApp({
      config: loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL,
        JWT_ACCESS_SECRET: ACCESS_SECRET,
        JWT_REFRESH_SECRET: "test-jwt-refresh-secret-minimum-32-characters!!",
        CORS_ORIGINS: "http://localhost:5173",
        API_PORT: "3000",
      }),
      db,
      logger: false,
    });
  });

  afterAll(async () => {
    try {
      await app.close();
      await deleteTestSchools(db, schoolIds);
    } finally {
      await pool.end();
    }
  });

  it("changes the given fields only, and can empty the author", async () => {
    const schoolId = await createSchool();
    const token = await tokenFor(schoolId, "librarian");
    const { id } = await insertTitle(schoolId);

    const corrected = await update(token, id, { title: "Sentetik Kitap", pageCount: 232 });
    expect(corrected.statusCode, corrected.body).toBe(200);
    expect(corrected.json()).toMatchObject({
      title: "Sentetik Kitap",
      author: "TÜM YAZARLAR",
      publicationYear: 2011,
      pageCount: 232,
    });

    for (const author of [null, "  "]) {
      const emptied = await update(token, id, { author });
      expect(emptied.statusCode, emptied.body).toBe(200);
      expect(emptied.json()).toMatchObject({ title: "Sentetik Kitap", author: null });
    }
    const audits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(eq(auditLogs.schoolId, schoolId), eq(auditLogs.action, "MATERIAL_UPDATED")));
    expect(audits).toHaveLength(3);
  });

  it("leaves the same record of another school as it is", async () => {
    const [own, other] = [await createSchool(), await createSchool()];
    const token = await tokenFor(own, "librarian");
    const mine = await insertTitle(own);
    const theirs = await insertTitle(other, mine.catalogRecordId);

    expect((await update(token, mine.id, { author: "Sentetik Yazar" })).statusCode).toBe(200);
    expect((await recordOf(mine.id))?.author).toBe("Sentetik Yazar");
    expect((await recordOf(theirs.id))?.author).toBe("TÜM YAZARLAR");

    expect((await update(token, theirs.id, { title: "Yabancı" })).statusCode).toBe(404);
    expect((await recordOf(theirs.id))?.title).toBe("Sentetik Kitab");
  });

  it("is for administrators and librarians, and refuses a title without a name", async () => {
    const schoolId = await createSchool();
    const { id } = await insertTitle(schoolId);
    for (const role of ["teacher", "student_assistant"] as const) {
      const res = await update(await tokenFor(schoolId, role), id, { title: "Yasak" });
      expect(res.statusCode, role).toBe(403);
    }
    const admin = await tokenFor(schoolId, "school_admin");
    for (const payload of [{ title: " " }, { isbn: "9780306406158" }, {}]) {
      expect((await update(admin, id, payload)).statusCode).toBe(400);
    }
    expect((await recordOf(id))?.title).toBe("Sentetik Kitab");
  });
});
