/**
 * How a variant is named among supplies: "Cotton DK – Green", or just the
 * item for one without variations (its unnamed default variant).
 */
export function supplyName(itemName: string, variantName: string): string {
  return variantName ? `${itemName} – ${variantName}` : itemName;
}
