import { reminderCallback, withDeadline } from "@/lib/reminder-callback";

export const maxDuration = 30;

export async function POST(request: Request) {
  return withDeadline(reminderCallback(request), 25000);
}
