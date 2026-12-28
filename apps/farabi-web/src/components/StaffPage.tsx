import { useRef } from "react";
import { USER_ROLE_LABELS_TR, type StaffRole } from "@farabi/shared";
import {
  createStaff,
  listStaffAccounts,
  resetStaffPassword,
  setStaffActive,
} from "../lib/staff-client";
import { AccountsPage } from "./AccountsPage";

const ROLE_CHOICES: ReadonlyArray<{ role: StaffRole; rights: string }> = [
  {
    role: "librarian",
    rights: "Ödünç, katalog, öğrenci, öğretmen ve rapor işlemlerini yapar.",
  },
  {
    role: "student_assistant",
    rights: "Yalnızca ödünç verir, iade alır ve barkod sorgular.",
  },
  {
    role: "school_admin",
    rights:
      "Kütüphanecinin yaptığı her işi yapar; ayrıca okul ayarlarını, yedeği ve görevli hesaplarını yönetir.",
  },
];

export default function StaffPage({ ownUserId }: { ownUserId: string }) {
  const roleRef = useRef<StaffRole | null>(null);

  return (
    <AccountsPage
      ids={{ one: "staff", many: "staff" }}
      texts={{
        heading: "Görevliler",
        description:
          "Kütüphaneyi yürütenlerin hesapları. Parola unutulursa diye en az iki okul yöneticisi bulunsun.",
        newButton: "+ Yeni Görevli",
        searchLabel: "Görevlilerde ara",
        loading: "Görevliler yükleniyor...",
        noMatch: "Kriterlere uygun görevli bulunamadı.",
        empty: "Henüz görevli hesabı yok.",
        paginationLabel: "Görevliler sayfalama",
        total: (count) => `Toplam ${count} görevli`,
        createTitle: "Yeni Görevli Hesabı",
        issuedTitle: "Görevli Giriş Bilgileri",
        resetTitle: "Görevli Parolasını Sıfırla",
        deactivateTitle: "Görevli Hesabını Pasife Al",
        deactivateConsequence: " ve yeni giriş yapılamaz",
      }}
      column={{
        header: "Görev",
        render: (staff) => USER_ROLE_LABELS_TR[staff.role],
      }}
      ownUserId={ownUserId}
      createFields={
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Görev</legend>
          {ROLE_CHOICES.map(({ role, rights }) => (
            <div key={role} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                id={`new-staff-role-${role}`}
                name="new-staff-role"
                required
                aria-describedby={`new-staff-rights-${role}`}
                onChange={() => {
                  roleRef.current = role;
                }}
                className="mt-1"
              />
              <div>
                <label htmlFor={`new-staff-role-${role}`}>
                  {USER_ROLE_LABELS_TR[role]}
                </label>
                <p
                  id={`new-staff-rights-${role}`}
                  className="text-xs"
                  style={{ color: "var(--farabi-text-muted)" }}
                >
                  {rights}
                </p>
              </div>
            </div>
          ))}
        </fieldset>
      }
      list={listStaffAccounts}
      create={async (input) => {
        const { staff, ...login } = await createStaff({
          ...input,
          role: roleRef.current!,
        });
        return { ...staff, ...login };
      }}
      setActive={setStaffActive}
      resetPassword={async (userId) => {
        const { staff, ...login } = await resetStaffPassword(userId);
        return { ...staff, ...login };
      }}
    />
  );
}
