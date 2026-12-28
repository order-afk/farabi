import {
  paginatedStaffAccountsResponseSchema,
  staffAccountDtoSchema,
  staffCredentialsResponseSchema,
  type CreateStaffInput,
  type PaginatedStaffAccountsResponse,
  type StaffAccountDto,
  type StaffAccountsListQuery,
  type StaffCredentialsResponse,
} from "@farabi/shared";
import { requestJson, toQueryString } from "./api-client";

export function listStaffAccounts(
  query: StaffAccountsListQuery,
): Promise<PaginatedStaffAccountsResponse> {
  return requestJson(
    `/api/v1/staff${toQueryString(query)}`,
    paginatedStaffAccountsResponseSchema,
    "Görevli listesi yüklenemedi.",
  );
}

export function createStaff(
  input: CreateStaffInput,
): Promise<StaffCredentialsResponse> {
  return requestJson(
    "/api/v1/staff",
    staffCredentialsResponseSchema,
    "Görevli hesabı oluşturulamadı.",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function setStaffActive(
  userId: string,
  isActive: boolean,
): Promise<StaffAccountDto> {
  return requestJson(
    `/api/v1/staff/${encodeURIComponent(userId)}`,
    staffAccountDtoSchema,
    "Görevli hesabı güncellenemedi.",
    { method: "PATCH", body: JSON.stringify({ isActive }) },
  );
}

export function resetStaffPassword(
  userId: string,
): Promise<StaffCredentialsResponse> {
  return requestJson(
    `/api/v1/staff/${encodeURIComponent(userId)}/reset-password`,
    staffCredentialsResponseSchema,
    "Görevli parolası sıfırlanamadı.",
    { method: "POST" },
  );
}
