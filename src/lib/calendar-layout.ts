/** A timed item's occupied interval includes its travel time. */
type TimedEntry = {
  id: string;
  date: string;
  startTime: string | null;
  durationMinutes: number | null;
  leaveTime: string | null;
  leavesPreviousDay: boolean;
};

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;

export function layoutCalendarItems<T extends TimedEntry>(items: T[], date: string) {
  const day = dayNumber(date);
  const blocks = items.flatMap((item) => {
    if (!item.startTime || !item.durationMinutes) return [];
    const start = (dayNumber(item.date) - day) * 1440 + minutes(item.startTime);
    const leave = item.leaveTime
      ? (dayNumber(item.date) - day - Number(item.leavesPreviousDay)) * 1440 + minutes(item.leaveTime)
      : start;
    const end = start + item.durationMinutes;
    if (end <= 0 || leave >= 1440) return [];
    return [{ item, start: Math.max(0, leave), end: Math.min(1440, end), travelEnd: Math.max(0, Math.min(1440, start)), lane: 0, lanes: 1 }];
  }).sort((a, b) => a.start - b.start || a.end - b.end);

  for (let i = 0; i < blocks.length;) {
    let end = blocks[i].end;
    let j = i + 1;
    while (j < blocks.length && blocks[j].start < end) {
      end = Math.max(end, blocks[j].end);
      j++;
    }
    const laneEnds: number[] = [];
    for (let k = i; k < j; k++) {
      const block = blocks[k];
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= block.start);
      if (lane < 0) lane = laneEnds.length;
      block.lane = lane;
      laneEnds[lane] = block.end;
    }
    for (let k = i; k < j; k++) blocks[k].lanes = laneEnds.length;
    i = j;
  }
  return blocks;
}

export function calendarHeading(from: string, to: string, today: string, view: "week" | "month") {
  const [year, month, day] = from.split("-").map(Number);
  const [endYear, endMonth, endDay] = to.split("-").map(Number);
  const currentYear = Number(today.slice(0, 4));
  const suffix = (value: number) => value === currentYear ? "" : `, ${value}`;
  if (view === "month") return `Tháng ${month}${suffix(year)}`;
  if (year === endYear && month === endMonth) return `${day} – ${endDay} tháng ${month}${suffix(year)}`;
  return `${day} tháng ${month}${year !== endYear ? suffix(year) : ""} – ${endDay} tháng ${endMonth}${suffix(endYear)}`;
}
