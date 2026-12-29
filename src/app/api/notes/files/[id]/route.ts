import { getUser } from "@/lib/session";
import { readNoteFile } from "@/lib/note-files";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return new Response(null, { status: 401 });
  const { id } = await ctx.params;
  return readNoteFile(user.id, id, new URL(request.url).searchParams.get("download") === "1");
}
