import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventRow, Task } from "../db/schema.ts";
import { expandEventOccurrences, type TimedEntry } from "./schedule.ts";
import { deliveryText, isCurrent, planReminders, reminderKey, reminderText } from "./reminder-plan.ts";

const settings = { enabled: true, reviewTime: "22:30" };
const off = { ...settings, enabled: false };
const date = "2028-02-29";
const from = new Date("2028-02-29T06:45:00Z");
const to = new Date("2028-02-29T15:30:00Z");
const common = {
  important: null, urgent: null, categoryId: null, categoryUndoId: null, projectId: null, stageId: null, projectPosition: 0,
  seriesId: null, seriesDate: null,
  id: "1",
  userId: "u",
  title: "Khám răng",
  startTime: "14:00:00",
  durationMinutes: 60,
  travelMinutes: 0,
  remindMinutes: 15,
  createdAt: new Date(0),
  deletedAt: null,
};

function task(changes: Partial<Task> = {}): TimedEntry {
  return {
    kind: "task",
    done: false,
    date,
    task: {
      ...common,
      plannedDate: date,
      completedAt: null,
      notes: "",
      dueDate: null,
      checklist: [],
      ...changes,
    },
  };
}

const event: EventRow = {
  ...common,
  location: "A",
  date,
  repeatsWeekly: true,
  repeatUntil: "2028-03-14",
};

test("Vietnam departure and reminder cross New Year but open the occurrence date", () => {
  const entry: TimedEntry = {
    kind: "event",
    date: "2028-01-01",
    done: false,
    event: { ...event, date: "2028-01-01", startTime: "00:10", travelMinutes: 40 },
  };
  const messages = planReminders([entry], settings, new Date("2027-12-31T16:00Z"), new Date("2027-12-31T17:00Z"));
  assert.deepEqual(messages, [{ kind: "event", id: "1", date: entry.date, at: "2027-12-31T16:15:00.000Z" }]);
  assert.deepEqual(reminderText(messages[0], entry, "vi"), {
    title: "Đi lúc 23:30: Khám răng",
    body: "Hẹn 00:10, di chuyển 40 phút. A",
    url: "/?date=2028-01-01",
  });
});

test("leap day includes from, excludes to, and skips past or inactive entries", () => {
  const entries = [
    task(),
    task({ remindMinutes: null }),
    task({ remindMinutes: 16 }),
    task({ deletedAt: from }),
    task({ completedAt: from }),
    { ...task(), done: true },
    task({ startTime: null }),
    task({ plannedDate: "2028-03-01" }),
  ];
  assert.deepEqual(planReminders(entries, settings, from, to), [
    { kind: "task", id: "1", date, at: from.toISOString() },
  ]);
  assert.deepEqual(planReminders(entries, settings, from, from), []);
  assert.deepEqual(planReminders(entries, settings, new Date(+from + 1), to), []);
});

test("weekly occurrences omit cancellations and include the final date", () => {
  const dates = expandEventOccurrences(event, date, "2028-03-21", new Set(["2028-03-07"]));
  const entries = dates.map((date): TimedEntry => ({ kind: "event", date, event, done: false }));
  const messages = planReminders(entries, settings, from, new Date("2028-03-22T00:00Z")).filter(
    (m) => m.kind === "event",
  );
  assert.deepEqual(
    messages.map((m) => m.date),
    [date, "2028-03-14"],
  );
  assert.equal(new Set(messages.map(reminderKey)).size, 2);
  assert.equal(isCurrent(messages[1], entries[1], settings), true);
  assert.equal(isCurrent(messages[1], null, settings), false);
  assert.equal(
    isCurrent(messages[1], { ...entries[1], kind: "event", event: { ...event, repeatUntil: date } }, settings),
    false,
  );
});

test("replanning is stable and delivery rejects stale items and disabled reminders", () => {
  const [message] = planReminders([task()], settings, from, to);
  const [again] = planReminders([task({ title: "B" })], settings, from, to);
  assert.equal(reminderKey(message), reminderKey(again));
  assert.equal(isCurrent(message, task(), settings), true);
  for (const entry of [
    null,
    task({ id: "2" }),
    task({ startTime: "14:05" }),
    task({ travelMinutes: 1 }),
    task({ deletedAt: from }),
    task({ completedAt: from }),
    task({ remindMinutes: null }),
  ])
    assert.equal(isCurrent(message, entry, settings), false);
  assert.equal(isCurrent(message, task(), off), false);
  assert.deepEqual(planReminders([task()], off, from, new Date(+to + 1)), []);
});

test("reviews run every day including weekends and reject obsolete times", () => {
  const messages = planReminders([], settings, to, new Date("2028-03-07T15:30Z"));
  assert.equal(messages.length, 7);
  assert.deepEqual(messages[0], { kind: "review", date, at: to.toISOString() });
  assert.equal(messages[6].date, "2028-03-06");
  assert.equal(isCurrent(messages[0], null, settings), true);
  assert.equal(isCurrent(messages[0], null, off), false);
  assert.equal(isCurrent(messages[0], null, { ...settings, reviewTime: "22:31" }), false);
  assert.deepEqual(reminderText(messages[0], null, "vi"), {
    title: "Chốt ngày và lên kế hoạch ngày mai",
    body: "",
    url: "/review",
  });
});

test("absolute text works for every lead and long Unicode titles", () => {
  for (const remindMinutes of [0, 15, 90]) {
    const entry = task({ remindMinutes });
    const [message] = planReminders([entry], settings, new Date("2028-02-29T05:00Z"), to);
    assert.equal(message.at, new Date(Date.parse("2028-02-29T07:00Z") - remindMinutes * 60000).toISOString());
    assert.deepEqual(reminderText(message, entry), { title: "14:00: Khám răng", body: "", url: "/?date=" + date });
  }
  const entry = task({ title: "🌿".repeat(250), travelMinutes: 40, remindMinutes: 0 });
  const [message] = planReminders([entry], settings, new Date("2028-02-29T06:20Z"), to);
  const text = reminderText(message, entry, "vi");
  assert.match(text.title, /^Đi lúc 13:20: 🌿+…$/u);
  assert.ok(Array.from(text.title).length <= 80);
  assert.equal(text.body, "Hẹn 14:00, di chuyển 40 phút.");
});

test("item TTL reaches start plus five minutes and delayed text stays accurate", () => {
  const [m] = planReminders([task()], settings, from, to);
  const at = (time: string) => new Date(date + "T" + time + "Z");
  for (const [time, ttl] of [["06:45", 1200], ["06:57", 480], ["07:03", 120], ["07:04:59", 60], ["07:05", 60]] as const) {
    assert.deepEqual(deliveryText(m, task(), at(time)), {
      title: "14:00: Khám răng", body: "", url: "/?date=" + date, ttl,
    });
  }
  assert.equal(deliveryText(m, task(), at("07:05:01")), null);
  const travel = task({ travelMinutes: 40 });
  const [trip] = planReminders([travel], settings, at("06:00"), to);
  assert.deepEqual(deliveryText(trip, travel, at("06:30"), "vi"), {
    title: "Đi lúc 13:20: Khám răng", body: "Hẹn 14:00, di chuyển 40 phút.", url: "/?date=" + date, ttl: 2100,
  });
});

test("review TTL reaches the next Vietnam 03:00 with a 60-second floor", () => {
  const cutoff = new Date("2028-02-29T20:00Z");
  const [review] = planReminders([], settings, to, cutoff);
  assert.equal(deliveryText(review, null, to)?.ttl, 16200);
  assert.equal(deliveryText(review, null, new Date(+cutoff - 1000))?.ttl, 60);
  assert.equal(deliveryText(review, null, cutoff), null);
  const before = new Date("2028-02-29T19:30Z");
  const [early] = planReminders([], { enabled: true, reviewTime: "02:30" }, before, cutoff);
  assert.equal(deliveryText(early, null, before)?.ttl, 1800);
});

test("every reminder payload uses English or Vietnamese and preserves user titles and locations", () => {
  const message = { kind: "task" as const, id: "1", date, at: from.toISOString() };
  for (const locale of ["en", "vi"] as const) {
    const review = reminderText({ kind: "review", date, at: to.toISOString() }, null, locale);
    assert.equal(review.title, locale === "en" ? "Review today and plan tomorrow" : "Chốt ngày và lên kế hoạch ngày mai");
    assert.equal(review.body, "");
    assert.equal(review.url, "/review");
    for (const kind of ["task", "event"] as const) {
      for (const travel of [0, 40, 90]) {
        const entry: TimedEntry = kind === "task" ? task({ travelMinutes: travel }) : { kind, event: { ...event, travelMinutes: travel }, date, done: false };
        const text = reminderText({ ...message, kind }, entry, locale);
        assert.ok(text.title.includes("Khám răng"));
        if (!travel) { assert.equal(text.title, "14:00: Khám răng"); assert.equal(text.body, ""); }
        else {
          assert.ok(text.title.startsWith(locale === "en" ? "Leave at " : "Đi lúc "));
          assert.equal(text.body, (locale === "en" ? `Appointment 14:00, travel ${travel === 40 ? "40 min" : "1 h 30 min"}.` : `Hẹn 14:00, di chuyển ${travel === 40 ? "40 phút" : "1 giờ 30 phút"}.`) + (kind === "event" ? " A" : ""));
        }
        assert.equal(text.url, "/?date=" + date);
      }
    }
  }
  assert.equal(reminderText({ kind: "review", date, at: to.toISOString() }, null).title, "Review today and plan tomorrow");
});
