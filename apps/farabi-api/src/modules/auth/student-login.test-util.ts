import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { schools, students, users, type FarabiDatabase } from "../../db/index";
import { hashStudentCardCode } from "./crypto";
import { REFRESH_COOKIE_NAME } from "./routes";

export const TEST_STUDENT_CARD_CODE =
  process.env.SEED_STUDENT_CARD_CODE?.trim() || "246810";

/**
 * Authenticates a test student via the real `POST /api/v1/auth/student-card-login` endpoint.
 * Ensures the student row has a known 6-digit card code hash before signing in.
 */
export async function loginStudentByCard(
  app: FastifyInstance,
  db: FarabiDatabase,
  opts: {
    schoolId?: string;
    schoolCode?: string;
    username?: string;
    userId?: string;
    studentId?: string;
    schoolNumber?: string;
    cardCode?: string;
    ensureStudentRow?: boolean;
  },
) {
  const cardCode = opts.cardCode ?? TEST_STUDENT_CARD_CODE;

  let resolvedUserId = opts.userId;
  if (!resolvedUserId && opts.username) {
    const [u] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, opts.username))
      .limit(1);
    resolvedUserId = u?.id;
  }

  let studentRow:
    | {
        id: string;
        schoolId: string;
        schoolNumber: string;
        cardCodeIssuedAt: Date | null;
      }
    | undefined;

  if (opts.studentId) {
    [studentRow] = await db
      .select({
        id: students.id,
        schoolId: students.schoolId,
        schoolNumber: students.schoolNumber,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      })
      .from(students)
      .where(eq(students.id, opts.studentId))
      .limit(1);
  } else if (resolvedUserId) {
    [studentRow] = await db
      .select({
        id: students.id,
        schoolId: students.schoolId,
        schoolNumber: students.schoolNumber,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      })
      .from(students)
      .where(
        opts.schoolId
          ? and(
              eq(students.schoolId, opts.schoolId),
              eq(students.userId, resolvedUserId),
            )
          : eq(students.userId, resolvedUserId),
      )
      .limit(1);
  } else if (opts.schoolId && opts.schoolNumber) {
    [studentRow] = await db
      .select({
        id: students.id,
        schoolId: students.schoolId,
        schoolNumber: students.schoolNumber,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      })
      .from(students)
      .where(
        and(
          eq(students.schoolId, opts.schoolId),
          eq(students.schoolNumber, opts.schoolNumber),
        ),
      )
      .limit(1);
  } else if (opts.schoolNumber) {
    [studentRow] = await db
      .select({
        id: students.id,
        schoolId: students.schoolId,
        schoolNumber: students.schoolNumber,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      })
      .from(students)
      .where(eq(students.schoolNumber, opts.schoolNumber))
      .limit(1);
  }

  if (!studentRow && opts.ensureStudentRow && opts.schoolId && resolvedUserId) {
    const [created] = await db
      .insert(students)
      .values({
        schoolId: opts.schoolId,
        userId: resolvedUserId,
        schoolNumber: opts.schoolNumber ?? `TST-${resolvedUserId.slice(0, 8).toUpperCase()}`,
        firstName: "Sentetik",
        lastName: "Test",
        grade: "9",
        section: "A",
        isActive: true,
      })
      .returning({
        id: students.id,
        schoolId: students.schoolId,
        schoolNumber: students.schoolNumber,
        cardCodeIssuedAt: students.cardCodeIssuedAt,
      });
    studentRow = created;
  }

  if (!studentRow) {
    throw new Error(
      `Test student not found for loginStudentByCard(${JSON.stringify(opts)})`,
    );
  }

  const cardCodeHash = await hashStudentCardCode(cardCode);
  const cardCodeIssuedAt = new Date(
    Math.max(Date.now(), (studentRow.cardCodeIssuedAt?.getTime() ?? 0) + 1),
  );
  await db
    .update(students)
    .set({ cardCodeHash, cardCodeIssuedAt })
    .where(eq(students.id, studentRow.id));

  let schoolCode = opts.schoolCode;
  if (!schoolCode) {
    const [school] = await db
      .select({ code: schools.code })
      .from(schools)
      .where(eq(schools.id, studentRow.schoolId))
      .limit(1);
    schoolCode = school?.code;
  }

  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/student-card-login",
    payload: {
      ...(schoolCode ? { schoolCode } : {}),
      schoolNumber: studentRow.schoolNumber,
      cardCode,
    },
  });

  const cookie =
    res.cookies.find((c) => c.name === REFRESH_COOKIE_NAME)?.value ?? "";
  const body =
    res.statusCode === 200
      ? res.json<{ accessToken: string }>()
      : { accessToken: "" };
  return {
    res,
    accessToken: body.accessToken,
    refreshCookie: cookie,
    schoolCode: schoolCode ?? "",
    schoolNumber: studentRow.schoolNumber,
  };
}
