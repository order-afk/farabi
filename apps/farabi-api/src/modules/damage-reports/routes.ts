import {
  createDamageReportSchema,
  damageReportsPdfQuerySchema,
  listDamageReportsQuerySchema,
  updateDamageReportSchema,
} from "@farabi/shared";
import type { FastifyInstance } from "fastify";
import type { FarabiDatabase } from "../../db/index";
import type { createAuthGuards } from "../../plugins/auth-guard";
import { parseUuidParam } from "../inventory-helpers";
import { generateDamageReportsPdf } from "./pdf-report";
import {
  createDamageReport,
  getDamageReport,
  listDamageReports,
  updateDamageReport,
} from "./service";

interface RegisterDamageReportRoutesDeps {
  db: FarabiDatabase;
  guards: ReturnType<typeof createAuthGuards>;
}

/**
 * Damage reporting & resolution endpoints.
 * Strictly restricted to `school_admin` and `librarian` (least privilege):
 * `student_assistant`, `teacher`, and `student` receive 403 via requireAuth + requireRole.
 */
export async function registerDamageReportRoutes(
  app: FastifyInstance,
  deps: RegisterDamageReportRoutesDeps,
): Promise<void> {
  const { db, guards } = deps;
  const staffPreHandler = [
    guards.requireAuth,
    guards.requireRole(["school_admin", "librarian"]),
  ];

  app.get(
    "/api/v1/damage-reports",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const query = listDamageReportsQuerySchema.parse(req.query ?? {});
      const data = await listDamageReports(db, req.auth!.schoolId, query);
      return reply.code(200).header("Cache-Control", "no-store").send(data);
    },
  );

  app.post(
    "/api/v1/damage-reports",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const body = createDamageReportSchema.parse(req.body);
      const result = await createDamageReport(db, req.auth!, body);
      return reply.code(201).send(result);
    },
  );

  app.get(
    "/api/v1/damage-reports/report/pdf",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const query = damageReportsPdfQuerySchema.parse(req.query ?? {});
      const { buffer, filename } = await generateDamageReportsPdf(
        db,
        req.auth!,
        query,
      );
      return reply
        .code(200)
        .header("Content-Type", "application/pdf")
        .header("Content-Disposition", `attachment; filename="${filename}"`)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .send(buffer);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/damage-reports/:id",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const reportId = parseUuidParam(req.params.id, "hasar kaydı");
      const report = await getDamageReport(db, req.auth!.schoolId, reportId);
      return reply.code(200).header("Cache-Control", "no-store").send(report);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/v1/damage-reports/:id",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const reportId = parseUuidParam(req.params.id, "hasar kaydı");
      const body = updateDamageReportSchema.parse(req.body);
      const result = await updateDamageReport(db, req.auth!, reportId, body);
      return reply.code(200).send(result);
    },
  );
}
