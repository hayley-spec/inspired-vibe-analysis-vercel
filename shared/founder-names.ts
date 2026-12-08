export const MAX_FOUNDER_NAMES = 4;
export const MAX_FOUNDER_INPUT = 326;

export function parseFounderNames(value: unknown): string[] {
  if (value === undefined || value === null || value === "") return [];
  if (typeof value !== "string" || value.length > MAX_FOUNDER_INPUT)
    throw new Error("Enter up to four full founder or owner names, separated by commas.");
  if (!value.trim()) return [];
  const parts = value.split(",").map(s => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (parts.length > MAX_FOUNDER_NAMES || parts.some(s =>
    s.length > 80 || !/^[\p{L}\p{M}.'’\- ]+$/u.test(s) || !/\p{L}/u.test(s)))
    throw new Error("Enter up to four founder or owner names, up to 80 characters each, separated by commas.");
  const names = new Map<string, string>();
  for (const name of parts) {
    const key = name.normalize("NFKC").toLowerCase();
    if (!names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}
