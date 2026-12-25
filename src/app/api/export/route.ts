import { auth } from "@/lib/auth";
import { exportResponse } from "@/lib/export";

export async function GET(request: Request) {
  return exportResponse(async () => (await auth.api.getSession({ headers: request.headers }))?.user);
}
