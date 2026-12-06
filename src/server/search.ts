/**
 * The `like` pattern for text containing `search` as typed: its `%`, `_`
 * and `\` match themselves, not any text.
 */
export function containing(search: string): string {
  return `%${search.replace(/[\\%_]/g, "\\$&")}%`;
}
