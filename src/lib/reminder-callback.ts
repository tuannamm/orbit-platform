import { uuid } from "./push.ts";
import { verified } from "./qstash.ts";
import { deliverReminder } from "./reminders.ts";
import { isValidIsoDate } from "./ui-dates.ts";

export async function reminderCallback(request: Request, transport?: Parameters<typeof deliverReminder>[2]) {
  const body = await request.text();
  const signature = request.headers.get("upstash-signature") ?? "";
  if (!(await verified(body, signature, undefined, undefined, "/api/reminders")))
    return new Response(null, { status: 401 });
  let m;
  try {
    m = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    !m ||
    typeof m.userId !== "string" ||
    !m.userId ||
    !isValidIsoDate(m.date) ||
    typeof m.at !== "string" ||
    !Number.isFinite(Date.parse(m.at)) ||
    new Date(m.at).toISOString() !== m.at ||
    (m.kind === "review"
      ? Object.keys(m).length !== 4
      : !["task", "event"].includes(m.kind) || !uuid(m.id) || Object.keys(m).length !== 5)
  )
    return new Response(null, { status: 400 });
  return new Response(null, { status: await deliverReminder(m, undefined, transport).catch(() => 500) });
}

export async function withDeadline(work: Promise<Response>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const retry = () => new Response(null, { status: 500 });
  const timeout = new Promise<Response>((resolve) => {
    timer = setTimeout(() => resolve(retry()), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch {
    return retry();
  } finally {
    clearTimeout(timer);
  }
}
