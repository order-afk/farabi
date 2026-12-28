import type {
  CreateMaterialInput,
  MaterialSummaryDto,
  MaterialType,
  UpdateMaterialInput,
} from "@farabi/shared";

/** The bibliographic fields as they are typed. */
export interface MaterialFormValues {
  title: string;
  author: string;
  isbn: string;
  publisher: string;
  publicationYear: string;
  editionNumber: string;
  deweyCode: string;
  pageCount: string;
  materialType: MaterialType;
}

export const EMPTY_MATERIAL_FORM: MaterialFormValues = {
  title: "",
  author: "",
  isbn: "",
  publisher: "",
  publicationYear: "",
  editionNumber: "",
  deweyCode: "",
  pageCount: "",
  materialType: "book",
};

export function materialFormValues(material: MaterialSummaryDto): MaterialFormValues {
  const text = (value: string | number | null | undefined) => String(value ?? "");
  return {
    title: material.title,
    author: text(material.author),
    isbn: text(material.isbn),
    publisher: text(material.publisher),
    publicationYear: text(material.publicationYear),
    editionNumber: text(material.editionNumber),
    deweyCode: text(material.deweyCode),
    pageCount: text(material.pageCount),
    materialType: material.materialType,
  };
}

function readForm(values: MaterialFormValues) {
  const text = (value: string) => value.trim() || null;
  const number = (value: string) => (value.trim() ? Number(value) : null);
  return {
    title: values.title.trim(),
    author: text(values.author),
    isbn: text(values.isbn),
    publisher: text(values.publisher),
    publicationYear: number(values.publicationYear),
    editionNumber: number(values.editionNumber),
    deweyCode: text(values.deweyCode),
    pageCount: number(values.pageCount),
    materialType: values.materialType,
  };
}

export function newMaterialInput(values: MaterialFormValues): CreateMaterialInput {
  const { title, author, materialType, ...optional } = readForm(values);
  return {
    ...Object.fromEntries(
      Object.entries(optional).filter(([, value]) => value !== null),
    ),
    title,
    author: author ?? "",
    materialType,
    language: "tr",
  };
}

/** Only what differs from the title: the rest may have been changed by a colleague meanwhile. */
export function changedMaterialFields(
  material: MaterialSummaryDto,
  values: MaterialFormValues,
): UpdateMaterialInput {
  const before = readForm(materialFormValues(material));
  return Object.fromEntries(
    Object.entries(readForm(values)).filter(
      ([field, value]) => value !== before[field as keyof typeof before],
    ),
  );
}
