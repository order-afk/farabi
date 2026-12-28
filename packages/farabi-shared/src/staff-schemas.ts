import { z } from "zod";
import { newFullNameSchema, newUsernameSchema } from "./auth-schemas";
import type { UserRole } from "./constants";
import { paginatedMetaSchema } from "./inventory-schemas";
import {
  teacherAccountsListQuerySchema,
  updateTeacherSchema,
} from "./teacher-schemas";

/** The accounts that run the library, from the most rights to the fewest. */
export const STAFF_ROLES = [
  "school_admin",
  "librarian",
  "student_assistant",
] as const satisfies readonly UserRole[];

export type StaffRole = (typeof STAFF_ROLES)[number];

const staffRoleSchema = z.enum(STAFF_ROLES, { error: "Görev seçilmelidir." });

export const staffAccountsListQuerySchema = teacherAccountsListQuerySchema;

export type StaffAccountsListQuery = z.infer<typeof staffAccountsListQuerySchema>;

export const createStaffSchema = z.strictObject({
  fullName: newFullNameSchema,
  username: newUsernameSchema,
  role: staffRoleSchema,
});

export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = updateTeacherSchema;

export const staffAccountDtoSchema = z.object({
  userId: z.string().uuid(),
  fullName: z.string(),
  username: z.string(),
  role: staffRoleSchema,
  isActive: z.boolean(),
});

export type StaffAccountDto = z.infer<typeof staffAccountDtoSchema>;

export const paginatedStaffAccountsResponseSchema = z.object({
  items: z.array(staffAccountDtoSchema),
  meta: paginatedMetaSchema,
});

export type PaginatedStaffAccountsResponse = z.infer<
  typeof paginatedStaffAccountsResponseSchema
>;

/** Login details of a new account or after a password reset. */
export const staffCredentialsResponseSchema = z.object({
  staff: staffAccountDtoSchema,
  schoolCode: z.string().min(1),
  /** Shown once; the owner of the account replaces it at the next login. */
  temporaryPassword: z.string().min(8).max(128),
});

export type StaffCredentialsResponse = z.infer<
  typeof staffCredentialsResponseSchema
>;
