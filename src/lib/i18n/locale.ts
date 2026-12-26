export type Locale = "en" | "vi";
export const LOCALE_COOKIE = "orbit-locale";
export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "vi";
}
export function resolveLocale(account?: unknown, cookie?: unknown): Locale {
  return isLocale(account) ? account : isLocale(cookie) ? cookie : "en";
}
