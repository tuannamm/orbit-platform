import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDaysIso,
  buildMonthGrid,
  computeLeaveTime,
  estimateOptions,
  travelOptions,
  formatCompactDate,
  formatCountdownVi,
  formatDurationVi,
  formatFullDateAria,
  formatMonthLabel,
  formatShortTaskDate,
  isValidIsoDate,
  nextMondayIso,
  resolveActiveDate,
  shiftMonthKey,
} from "./ui-dates.ts";

describe("ui-dates", () => {
  it("validates ISO dates and falls back to today", () => {
    assert.equal(isValidIsoDate("2026-12-25"), true);
    assert.equal(isValidIsoDate("2024-02-29"), true);
    assert.equal(isValidIsoDate("2026-02-29"), false);
    assert.equal(isValidIsoDate("not-a-date"), false);
    assert.equal(isValidIsoDate("0000-01-01"), false);
    assert.equal(resolveActiveDate("2026-12-28", "2026-12-25"), "2026-12-28");
    assert.equal(resolveActiveDate("bad", "2026-12-25"), "2026-12-25");
    assert.equal(resolveActiveDate(undefined, "2026-12-25"), "2026-12-25");
  });

  it("builds a fixed 42-cell Monday-first month grid", () => {
    const dec = buildMonthGrid("2026-12", "2026-12-25");
    assert.equal(dec.length, 42);
    // 2026-12-01 is Tuesday -> first cell is Monday 2026-11-30
    assert.equal(dec[0].iso, "2026-11-30");
    assert.equal(dec[0].inMonth, false);
    assert.equal(dec[1].iso, "2026-12-01");
    assert.equal(dec[1].inMonth, true);
    // Index 6 is Sunday 2026-12-06
    assert.equal(dec[6].iso, "2026-12-06");
    assert.equal(dec[6].isSunday, true);
    const todayCell = dec.find((c) => c.iso === "2026-12-25");
    assert.equal(todayCell?.isToday, true);

    const feb = buildMonthGrid("2027-02", "2026-12-25");
    assert.equal(feb.length, 42);
    assert.equal(feb[0].iso, "2027-02-01");
  });

  it("formats compact labels, aria labels, and month shifts", () => {
    assert.equal(formatCompactDate("2026-12-25", "vi", "2025-12-25"), "T6, 25/12/2026");
    assert.equal(formatCompactDate("2026-12-27", "vi", "2025-12-25"), "CN, 27/12/2026");
    assert.equal(formatCompactDate(null), "Chưa chọn");
    assert.equal(formatShortTaskDate("2026-12-26", "2026-12-25"), "26/12");
    assert.equal(formatShortTaskDate("2027-01-02", "2026-12-25"), "02/01/2027");
    assert.equal(formatMonthLabel("2026-12"), "Tháng 12, 2026");
    assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
    assert.equal(shiftMonthKey("2026-01", -1), "2025-12");
    assert.equal(nextMondayIso("2026-12-25"), "2026-12-28");
    assert.equal(nextMondayIso("2026-12-27"), "2026-12-28");
    assert.equal(addDaysIso("2026-12-31", 1), "2027-01-01");
    assert.equal(
      formatFullDateAria("2026-12-25", "2026-12-25", 4, false),
      "Thứ Sáu, ngày 25 tháng 12 năm 2026, hôm nay, 4 mục đã xếp",
    );
    assert.equal(
      formatFullDateAria("2026-12-26", "2026-12-25", 0, true),
      "Thứ Bảy, ngày 26 tháng 12 năm 2026",
    );
  });

  it("formats durations, countdowns, and leave times", () => {
    assert.equal(formatDurationVi(0), "0 phút");
    assert.equal(formatDurationVi(45), "45 phút");
    assert.equal(formatDurationVi(60), "1 giờ");
    assert.equal(formatDurationVi(90), "1 giờ 30 phút");

    const now = Date.parse("2026-12-25T01:15:00Z"); // 08:15 VN
    assert.equal(formatCountdownVi("2026-12-25T01:50:00Z", now, "leave"), "Còn 35 phút");
    assert.equal(formatCountdownVi("2026-12-25T02:15:00Z", now, "start"), "Còn 1 giờ");
    assert.equal(formatCountdownVi("2026-12-25T02:35:00Z", now, "start"), "Còn 1 giờ 20 phút");
    assert.equal(formatCountdownVi("2026-12-25T01:10:00Z", now, "leave"), "Đến giờ xuất phát");

    assert.deepEqual(computeLeaveTime("09:30", 40), { time: "08:50", previousDay: false });
    assert.deepEqual(computeLeaveTime("00:15", 30), { time: "23:45", previousDay: true });
    assert.equal(computeLeaveTime("09:30", 0), null);
  });
});

  it("travel options keep an unlisted stored value in its sorted place", () => {
  const base = travelOptions("0");
  assert.deepEqual(base, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 120, 150, 180]);
  assert.deepEqual(travelOptions("45"), base);
  assert.deepEqual(travelOptions(""), base);
  assert.ok(travelOptions("23", "180").includes(23));
  assert.deepEqual(travelOptions("23").slice(4, 7), [20, 23, 25]);
  assert.equal(travelOptions("240").at(-1), 240);
  assert.equal(base.length, 18);
});

it("estimate options cover 0.25 to 12 hours and keep odd legacy values sorted", () => {
  const base = estimateOptions("");
  assert.equal(base.length, 48);
  assert.equal(base[0], 15);
  assert.equal(base.at(-1), 720);
  assert.deepEqual(estimateOptions("30"), base);
  assert.deepEqual(estimateOptions("0", "-15", "abc", "1.5"), base);
  assert.deepEqual(estimateOptions("10", "25", "900").slice(0, 4), [10, 15, 25, 30]);
  assert.equal(estimateOptions("900").at(-1), 900);
  assert.equal(estimateOptions("25", "25").filter((v) => v === 25).length, 1);
});
