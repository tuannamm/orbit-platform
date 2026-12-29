import { getUser } from "@/lib/session";
import { uploadNoteFile } from "@/lib/note-files";

export async function POST(request: Request) {
  const user = await getUser();
  if (!user) return new Response(null, { status: 401 });
  return uploadNoteFile(request, user.id);
}
