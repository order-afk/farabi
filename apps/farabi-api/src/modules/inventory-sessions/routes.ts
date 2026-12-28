import {
  createInventorySessionSchema,
  listInventoryMissingQuerySchema,
  listInventoryScansQuerySchema,
  listInventorySessionsQuerySchema,
  reconcileMarkLostRequestSchema,
  reconcileMoveToShelfRequestSchema,
  reconcileRestoreFoundRequestSchema,
  recordInventoryScanSchema,
  updateInventorySessionSchema,
} from "@farabi/shared";
import type { FastifyInstance } from "fastify";
import type { FarabiDatabase } from "../../db/index";
import type { createAuthGuards } from "../../plugins/auth-guard";
import { parseUuidParam } from "../inventory-helpers";
import { generateInventorySessionPdf } from "./pdf-report";
import {
  createInventorySession,
  getInventorySession,
  listInventoryMissingCopies,
  listInventoryScans,
  listInventorySessions,
  reconcileMarkMissingLost,
  reconcileMoveCopiesToShelf,
  reconcileRestoreFoundCopies,
  recordInventoryScan,
  transitionInventorySession,
} from "./service";

interface RegisterInventorySessionRoutesDeps {
  db: FarabiDatabase;
  guards: ReturnType<typeof createAuthGuards>;
}

export async function registerInventorySessionRoutes(
  app: FastifyInstance,
  deps: RegisterInventorySessionRoutesDeps,
): Promise<void> {
  const { db, guards } = deps;
  const staffPreHandler = [
    guards.requireAuth,
    guards.requireRole(["school_admin", "librarian"]),
  ];

  app.get(
    "/api/v1/inventory/sessions",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const query = listInventorySessionsQuerySchema.parse(req.query ?? {});
      const data = await listInventorySessions(db, req.auth!.schoolId, query);
      return reply.code(200).header("Cache-Control", "no-store").send(data);
    },
  );

  app.post(
    "/api/v1/inventory/sessions",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const body = createInventorySessionSchema.parse(req.body ?? {});
      const session = await createInventorySession(db, req.auth!, body);
      return reply.code(201).send(session);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const session = await getInventorySession(
        db,
        req.auth!.schoolId,
        sessionId,
      );
      return reply.code(200).header("Cache-Control", "no-store").send(session);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const body = updateInventorySessionSchema.parse(req.body);
      const session = await transitionInventorySession(
        db,
        req.auth!,
        sessionId,
        body.action,
      );
      return reply.code(200).send(session);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/scans",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const body = recordInventoryScanSchema.parse(req.body);
      const result = await recordInventoryScan(
        db,
        req.auth!,
        sessionId,
        body.code,
      );
      return reply.code(201).send(result);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/scans",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const query = listInventoryScansQuerySchema.parse(req.query ?? {});
      const data = await listInventoryScans(
        db,
        req.auth!.schoolId,
        sessionId,
        query,
      );
      return reply.code(200).header("Cache-Control", "no-store").send(data);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/missing",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const query = listInventoryMissingQuerySchema.parse(req.query ?? {});
      const data = await listInventoryMissingCopies(
        db,
        req.auth!.schoolId,
        sessionId,
        query,
      );
      return reply.code(200).header("Cache-Control", "no-store").send(data);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/reconcile/mark-lost",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const body = reconcileMarkLostRequestSchema.parse(req.body);
      const result = await reconcileMarkMissingLost(
        db,
        req.auth!,
        sessionId,
        body.copyIds,
      );
      return reply.code(200).send(result);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/reconcile/move-to-shelf",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const body = reconcileMoveToShelfRequestSchema.parse(req.body);
      const result = await reconcileMoveCopiesToShelf(
        db,
        req.auth!,
        sessionId,
        body,
      );
      return reply.code(200).send(result);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/reconcile/restore-found",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const body = reconcileRestoreFoundRequestSchema.parse(req.body);
      const result = await reconcileRestoreFoundCopies(
        db,
        req.auth!,
        sessionId,
        body.copyIds,
      );
      return reply.code(200).send(result);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/inventory/sessions/:id/report/pdf",
    { preHandler: staffPreHandler },
    async (req, reply) => {
      const sessionId = parseUuidParam(req.params.id, "sayım oturumu");
      const { buffer, filename } = await generateInventorySessionPdf(
        db,
        req.auth!,
        sessionId,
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
}
