import type { Supply } from "@/server/projects/materials";

/**
 * How a variant is named among supplies: "Cotton DK – Green", or just the
 * item for one without variations (its unnamed default variant).
 */
export function supplyName({
  itemName,
  name,
}: Pick<Supply, "itemName" | "name">) {
  return name ? `${itemName} – ${name}` : itemName;
}
