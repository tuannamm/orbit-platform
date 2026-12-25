import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";

export const getUser = cache(async () => (await auth.api.getSession({ headers: await headers() }))?.user);

export async function requireUser() {
  return (await getUser()) ?? redirect("/login");
}
