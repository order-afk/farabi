import {
  createTeacher,
  listTeacherAccounts,
  resetTeacherPassword,
  setTeacherActive,
} from "../lib/teachers-client";
import { AccountsPage } from "./AccountsPage";

export default function TeachersPage() {
  return (
    <AccountsPage
      ids={{ one: "teacher", many: "teachers" }}
      texts={{
        heading: "Öğretmenler",
        description:
          "Öğretmen giriş hesapları. Etkin öğretmenlere Dolaşım Masası’ndan kitap ödünç verilir.",
        newButton: "+ Yeni Öğretmen",
        searchLabel: "Öğretmenlerde ara",
        loading: "Öğretmenler yükleniyor...",
        noMatch: "Kriterlere uygun öğretmen bulunamadı.",
        empty: "Henüz öğretmen hesabı yok.",
        paginationLabel: "Öğretmenler sayfalama",
        total: (count) => `Toplam ${count} öğretmen`,
        createTitle: "Yeni Öğretmen Hesabı",
        issuedTitle: "Öğretmen Giriş Bilgileri",
        resetTitle: "Öğretmen Parolasını Sıfırla",
        deactivateTitle: "Öğretmen Hesabını Pasife Al",
        deactivateConsequence: ", yeni giriş yapılamaz ve ödünç verilemez",
      }}
      column={{
        header: "Aktif Ödünç",
        render: (teacher) => teacher.activeLoanCount,
      }}
      list={listTeacherAccounts}
      create={async (input) => {
        const { teacher, ...login } = await createTeacher(input);
        return { ...teacher, ...login };
      }}
      setActive={setTeacherActive}
      resetPassword={async (userId) => {
        const { teacher, ...login } = await resetTeacherPassword(userId);
        return { ...teacher, ...login };
      }}
    />
  );
}
