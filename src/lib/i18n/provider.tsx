"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { messagesFor } from "./messages";
import { LOCALE_COOKIE, resolveLocale, type Locale } from "./locale";

const LocaleContext = createContext<Locale | null>(null);
export function MessagesProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = locale;
    document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }, [locale]);
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}
export function useLocale(): Locale {
  const locale = useContext(LocaleContext);
  return locale ?? "en";
}
export function useMessages() {
  return messagesFor(useLocale());
}
// Global error replaces the root layout and cannot use its provider.
export function browserLocale(): Locale {
  if (typeof document === "undefined") return "en";
  return resolveLocale(undefined, document.cookie.split("; ").find(value => value.startsWith(`${LOCALE_COOKIE}=`))?.split("=")[1]);
}
