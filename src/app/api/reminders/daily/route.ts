import { withDeadline } from "@/lib/reminder-callback";
import { verified } from "@/lib/qstash";
import { daily } from "@/lib/reminders";

export const maxDuration = 60;

export async function POST(request: Request) {
  return withDeadline(run(request), 55000);
}

async function run(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("upstash-signature") ?? "";
  if (!(await verified(body, signature, undefined, undefined, "/api/reminders/daily")))
    return new Response(null, { status: 401 });
  if (body !== "{}") return new Response(null, { status: 400 });
  return new Response(null, { status: await daily(new Date()) });
}
