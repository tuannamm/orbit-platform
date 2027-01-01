import { auth } from "@/lib/auth";
import { exportResponse, exportLingoResponse } from "@/lib/export";

export async function GET(request: Request) {
  const respond = new URL(request.url).searchParams.get("app") === "lingo" ? exportLingoResponse : exportResponse;
  return respond(async () => (await auth.api.getSession({ headers: request.headers }))?.user);
}
