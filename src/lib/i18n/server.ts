import { cache } from "react";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "../../db/index";
import { userSettings } from "../../db/schema";
import { getUser } from "../session";
import { LOCALE_COOKIE, resolveLocale } from "./locale";
import { messagesFor } from "./messages";

export const getLocale = cache(async () => {
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const user = await getUser();
  if (!user) return resolveLocale(undefined, cookie);
  const [settings] = await db.select({ locale: userSettings.locale }).from(userSettings).where(eq(userSettings.userId, user.id));
  return resolveLocale(settings?.locale ?? "en");
});
export async function getMessages() {
  return messagesFor(await getLocale());
}
