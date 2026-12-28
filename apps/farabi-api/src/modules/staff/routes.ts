import type { FastifyInstance } from "fastify";
import {
  createStaffSchema,
  staffAccountsListQuerySchema,
  updateStaffSchema,
} from "@farabi/shared";
import type { FarabiDatabase } from "../../db/index";
import type { createAuthGuards } from "../../plugins/auth-guard";
import { parseUuidParam } from "../inventory-helpers";
import {
  createStaff,
  listStaffAccounts,
  resetStaffPassword,
  setStaffActive,
} from "./service";

interface RegisterStaffRoutesDeps {
  db: FarabiDatabase;
  guards: ReturnType<typeof createAuthGuards>;
}

export async function registerStaffRoutes(
  app: FastifyInstance,
  { db, guards }: RegisterStaffRoutesDeps,
): Promise<void> {
  const adminOnly = {
    preHandler: [guards.requireAuth, guards.requireRole(["school_admin"])],
  };

  app.get("/api/v1/staff", adminOnly, async (req, reply) => {
    const query = staffAccountsListQuerySchema.parse(req.query);
    return reply
      .code(200)
      .send(await listStaffAccounts(db, req.auth!.schoolId, query));
  });

  app.post("/api/v1/staff", adminOnly, async (req, reply) => {
    const input = createStaffSchema.parse(req.body);
    const created = await createStaff(db, req.auth!, input);
    return reply.code(201).header("Cache-Control", "no-store").send(created);
  });

  app.patch("/api/v1/staff/:userId", adminOnly, async (req, reply) => {
    const { userId } = req.params as { userId: string };
    const staffUserId = parseUuidParam(userId, "görevli");
    const { isActive } = updateStaffSchema.parse(req.body);
    return reply
      .code(200)
      .send(await setStaffActive(db, req.auth!, staffUserId, isActive));
  });

  app.post(
    "/api/v1/staff/:userId/reset-password",
    adminOnly,
    async (req, reply) => {
      const { userId } = req.params as { userId: string };
      const staffUserId = parseUuidParam(userId, "görevli");
      const issued = await resetStaffPassword(db, req.auth!, staffUserId);
      return reply.code(200).header("Cache-Control", "no-store").send(issued);
    },
  );
}
