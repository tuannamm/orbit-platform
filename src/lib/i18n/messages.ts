import { en } from "./en.ts";
import { vi } from "./vi.ts";
import { resolveLocale, type Locale } from "./locale.ts";
export type { Messages } from "./en.ts";
export type { Locale } from "./locale.ts";
export function messagesFor(locale: Locale) {
  return resolveLocale(locale) === "vi" ? vi : en;
}
