import { z } from "zod";
import { newFullNameSchema, newUsernameSchema } from "./auth-schemas";
import {
  teacherSummaryDtoSchema,
  teachersListQuerySchema,
} from "./circulation-schemas";
import { paginatedMetaSchema } from "./inventory-schemas";
import { activeFilterSchema } from "./student-schemas";

/** Teacher accounts of the school, inactive ones included. */
export const teacherAccountsListQuerySchema = teachersListQuerySchema.extend({
  isActive: activeFilterSchema,
});

export type TeacherAccountsListQuery = z.infer<
  typeof teacherAccountsListQuerySchema
>;

export const createTeacherSchema = z.strictObject({
  fullName: newFullNameSchema,
  username: newUsernameSchema,
});

export type CreateTeacherInput = z.infer<typeof createTeacherSchema>;

export const updateTeacherSchema = z.strictObject({
  isActive: z.boolean({ error: "Aktiflik durumu doğru/yanlış olmalıdır." }),
});

export type UpdateTeacherInput = z.infer<typeof updateTeacherSchema>;

export const teacherAccountDtoSchema = teacherSummaryDtoSchema.extend({
  isActive: z.boolean(),
  activeLoanCount: z.number().int().min(0),
});

export type TeacherAccountDto = z.infer<typeof teacherAccountDtoSchema>;

export const paginatedTeacherAccountsResponseSchema = z.object({
  items: z.array(teacherAccountDtoSchema),
  meta: paginatedMetaSchema,
});

export type PaginatedTeacherAccountsResponse = z.infer<
  typeof paginatedTeacherAccountsResponseSchema
>;

/** Login details of a new account or after a password reset. */
export const teacherCredentialsResponseSchema = z.object({
  teacher: teacherAccountDtoSchema,
  schoolCode: z.string().min(1),
  /** Shown once; the teacher replaces it at the next login. */
  temporaryPassword: z.string().min(8).max(128),
});

export type TeacherCredentialsResponse = z.infer<
  typeof teacherCredentialsResponseSchema
>;
