"use server";

import { clearAppData, type DataApp } from "@/lib/clear-app-data";
import { deleteStorageFile } from "@/lib/delete-storage-file";
import type { OwnedFile } from "@/lib/storage-usage";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE, isLocale } from "@/lib/i18n/locale";
import { getUser } from "@/lib/session";
import { db } from "@/db";
import { userSettings } from "@/db/schema";

export async function setLocale(value: unknown): Promise<import("@/lib/tasks").ActionResult> {
  if (!isLocale(value)) return { ok: false, code: "invalid", error: "localeInvalid" };
  try {
    const user = await getUser();
    if (user) {
      await db.insert(userSettings).values({ userId: user.id, locale: value })
        .onConflictDoUpdate({ target: userSettings.userId, set: { locale: value } });
    }
    (await cookies()).set(LOCALE_COOKIE, value, {
      path: "/", maxAge: 31536000, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch {
    return { ok: false, code: "error", error: "save" };
  }
}

export async function removeFile(file: OwnedFile) {
  const user = await getUser();
  if (!user) return "failed";
  try {
    const result = await deleteStorageFile(user.id, file);
    revalidatePath("/", "layout");
    return result;
  } catch {
    return "failed";
  }
}

export async function clearApplication(userId: string, app: DataApp, mode: "sample" | "all") {
  const user = await getUser();
  if (!user || user.id !== userId) return null;
  try {
    const result = await clearAppData(user.id, app, mode);
    revalidatePath("/", "layout");
    return result;
  } catch {
    return null;
  }
}
