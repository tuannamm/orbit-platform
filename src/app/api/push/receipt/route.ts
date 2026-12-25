import { redactFailure } from "@/db";
import { receipt, uuid } from "@/lib/push";

export async function POST(request: Request) {
  const data = await request.json().catch(() => null);
  if (!uuid(data?.id) || !uuid(data.token)) return new Response(null, { status: 400 });
  return new Response(null, { status: (await receipt(data.id, data.token).catch(redactFailure)) ? 204 : 404 });
}
