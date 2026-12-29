import { getUser } from "@/lib/session";
import { clearJournalSamples, listJournal } from "@/lib/journal";
import { isValidIsoDate } from "@/lib/ui-dates";

// Keep private search terms out of URLs and access logs.
export async function POST(request: Request) {
  const user = await getUser();
  if (!user || request.headers.get("X-Orbit-Journal") !== user.id) return new Response(null, { status: 403 });
  const data = await request.json().catch(() => null);
  if (typeof data?.query !== "string" || data.query.length > 120 || data.query.includes("\0") ||
      typeof data.favorites !== "boolean" ||
      (data.before !== undefined && !isValidIsoDate(data.before)) ||
      (data.month !== undefined && (typeof data.month !== "string" || !isValidIsoDate(data.month + "-01")))) {
    return new Response(null, { status: 400 });
  }
  try {
    return Response.json(await listJournal(user.id, data), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return new Response(null, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await getUser();
  if (!user || request.headers.get("X-Orbit-Journal") !== user.id) return new Response(null, { status: 403 });
  if (request.headers.get("X-Clear-Samples") !== "journal") return new Response(null, { status: 400 });
  await clearJournalSamples(user.id);
  return new Response(null, { status: 204 });
}
