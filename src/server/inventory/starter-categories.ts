import { randomUUID } from "node:crypto";

import type { Executor } from "@/db/client";
import { categories, categoryFields } from "@/db/schema";
import type { Locale } from "@/i18n/config";

import type { FieldKind } from "./categories";

type Translated = Record<Locale, string>;

const brand: Translated = { en: "Brand", "sr-Latn": "Proizvođač" };
const color: Translated = { en: "Color", "sr-Latn": "Boja" };
const material: Translated = { en: "Material", "sr-Latn": "Materijal" };
const sizeInMm: Translated = { en: "Size in mm", "sr-Latn": "Veličina u mm" };

/** The crochet categories, with their typical fields, new workspaces start with. */
const starterCategories: {
  name: Translated;
  fields: { name: Translated; kind: FieldKind }[];
}[] = [
  {
    name: { en: "Yarn", "sr-Latn": "Pređa" },
    fields: [
      { name: brand, kind: "text" },
      { name: { en: "Weight", "sr-Latn": "Debljina" }, kind: "text" },
      { name: { en: "Fiber", "sr-Latn": "Sastav" }, kind: "text" },
      { name: color, kind: "text" },
    ],
  },
  {
    name: { en: "Hooks", "sr-Latn": "Heklice" },
    fields: [
      { name: sizeInMm, kind: "number" },
      { name: material, kind: "text" },
    ],
  },
  {
    name: { en: "Safety eyes", "sr-Latn": "Sigurnosne oči" },
    fields: [
      { name: sizeInMm, kind: "number" },
      { name: color, kind: "text" },
    ],
  },
  {
    name: { en: "Buttons", "sr-Latn": "Dugmad" },
    fields: [
      { name: sizeInMm, kind: "number" },
      { name: color, kind: "text" },
      { name: material, kind: "text" },
    ],
  },
  {
    name: { en: "Stuffing", "sr-Latn": "Punjenje" },
    fields: [
      { name: material, kind: "text" },
      { name: brand, kind: "text" },
    ],
  },
  {
    name: { en: "Notions", "sr-Latn": "Pribor" },
    fields: [{ name: { en: "Type", "sr-Latn": "Vrsta" }, kind: "text" }],
  },
];

/**
 * Gives a new workspace the starter crochet categories, named in `locale`.
 * Runs inside the transaction that creates the workspace.
 */
export async function seedStarterCategories(
  tx: Executor,
  input: { workspaceId: string; locale: Locale },
): Promise<void> {
  const seeded = starterCategories.map((category) => ({
    ...category,
    id: randomUUID(),
  }));
  await tx.insert(categories).values(
    seeded.map((category) => ({
      id: category.id,
      workspaceId: input.workspaceId,
      name: category.name[input.locale],
    })),
  );
  await tx.insert(categoryFields).values(
    seeded.flatMap((category) =>
      category.fields.map((field, position) => ({
        categoryId: category.id,
        name: field.name[input.locale],
        kind: field.kind,
        position,
      })),
    ),
  );
}
