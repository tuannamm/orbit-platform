import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { fileReadResponse } from "@/lib/files";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  const { id } = await ctx.params;
  return fileReadResponse(request, id, {
    getUser: async () => (await auth.api.getSession({ headers: request.headers }))?.user,
  });
}
