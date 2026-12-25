import { redactFailure } from "@/db";
import { verified } from "@/lib/qstash";
import { deliver, uuid } from "@/lib/push";

export async function POST(request: Request) {
  const body = await request.text();
  if (!(await verified(body, request.headers.get("upstash-signature") ?? "")))
    return new Response(null, { status: 401 });
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!uuid(data?.id) || Object.keys(data).length !== 1) return new Response(null, { status: 400 });
  return new Response(null, { status: await deliver(data.id).catch(redactFailure) });
}
