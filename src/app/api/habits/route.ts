import { auth } from "@/lib/auth";
import { habitsResponse } from "@/lib/habits";

export async function GET(request: Request) {
  return habitsResponse(async () => (await auth.api.getSession({ headers: request.headers }))?.user);
}
