import { describe, expect, it } from "vitest";
import type { MaterialSummaryDto } from "@farabi/shared";
import {
  EMPTY_MATERIAL_FORM,
  changedMaterialFields,
  materialFormValues,
  newMaterialInput,
} from "./material-form";

const material: MaterialSummaryDto = {
  schoolMaterialId: "11111111-1111-4111-8111-111111111111",
  catalogRecordId: "22222222-2222-4222-8222-222222222222",
  isbn: null,
  title: "Sentetik Kitab",
  author: null,
  publisher: "Sentetik Yayın",
  publicationYear: 2005,
  editionNumber: null,
  deweyCode: null,
  materialType: "book",
  language: "tr",
  isLoanable: true,
  hasCover: false,
  coverVersion: null,
  totalCopies: 1,
  availableCopies: 1,
  loanedCopies: 0,
  createdAt: "2026-12-28T10:00:00.000Z",
};
const values = materialFormValues(material);

describe("material form", () => {
  it("sends nothing when nothing was changed, not even spaces", () => {
    expect(changedMaterialFields(material, values)).toEqual({});
    expect(
      changedMaterialFields(material, { ...values, title: " Sentetik Kitab ", author: "  " }),
    ).toEqual({});
  });

  it("sends the changed fields only, so that a colleague's change is not undone", () => {
    expect(
      changedMaterialFields(material, {
        ...values,
        title: "Sentetik Kitap",
        author: "Sentetik Yazar",
        isbn: "978-975-07-1938-7",
        pageCount: "232",
        materialType: "reference",
      }),
    ).toEqual({
      title: "Sentetik Kitap",
      author: "Sentetik Yazar",
      isbn: "978-975-07-1938-7",
      pageCount: 232,
      materialType: "reference",
    });
  });

  it("empties a field that was cleared", () => {
    expect(
      changedMaterialFields(
        { ...material, author: "Yanlış Yazar" },
        { ...values, author: "", publisher: " ", publicationYear: "" },
      ),
    ).toEqual({ author: null, publisher: null, publicationYear: null });
  });

  it("leaves empty fields out of a new title", () => {
    expect(
      newMaterialInput({
        ...EMPTY_MATERIAL_FORM,
        title: " Sentetik Kitap ",
        author: "Sentetik Yazar",
        publicationYear: "2005",
      }),
    ).toEqual({
      title: "Sentetik Kitap",
      author: "Sentetik Yazar",
      publicationYear: 2005,
      materialType: "book",
      language: "tr",
    });
  });
});
