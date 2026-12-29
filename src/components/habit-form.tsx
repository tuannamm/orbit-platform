"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveHabit } from "@/app/habits/actions";
import type { ColorKey } from "@/lib/category-colors";
import { isYesNoHabit } from "@/lib/habit-schedule";
import type { getHabits } from "@/lib/habits";
import { useMessages } from "@/lib/i18n/provider";
import { localDate } from "@/lib/tasks";
import { DatePickerField } from "./date-picker";
import { HabitIconPicker } from "./habit-icon";

type Data = Awaited<ReturnType<typeof getHabits>>;

export function HabitForm({ habit, data, close }: { habit?: Data["habits"][number]; data: Data; close: () => void }) {
  const m = useMessages();
  const t = m.habitForm;
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const today = localDate();
  const [start, setStart] = useState(habit?.startDate ?? today);
  const [icon, setIcon] = useState(habit?.icon ?? "circle-check");
  const [color, setColor] = useState<ColorKey>(habit?.color ?? "violet");
  const [direction, setDirection] = useState(habit?.direction ?? "build");
  const [choice, setMeasure] = useState<string>(!habit || isYesNoHabit(habit) ? "yesNo" : habit.measure);
  const measure = choice === "yesNo" && direction === "limit" ? "check" : choice;
  const yesNo = measure === "yesNo";
  const [frequency, setFrequency] = useState<string>(habit?.frequency ?? "daily");
  const [days, setDays] = useState(habit?.days ?? []);
  const [error, setError] = useState("");
  const [pending, submit] = useTransition();
  const pickDays = frequency === "weekdays" || frequency === "monthdays";
  const suffix = measure === "duration" ? ` (${t.minutes})` : "";

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector("h2")?.focus();
    return () => element.close();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || dialog.current?.querySelector("dialog[open]")) return;
    if (pickDays && !days.length) return setError(t.chooseDays);
    const form = new FormData(event.currentTarget);
    if (yesNo) {
      form.set("measure", "check");
      form.set("period", "day");
      form.set("target", "1");
    }
    setError("");
    submit(async () => {
      try {
        const result = await saveHabit(form);
        if (!result.ok) {
          const code = result.error;
          setError(code === "invalid" || code === "duplicate" || code === "missing" || code === "locked" ? t[code] : m.errors.save);
          return;
        }
        router.refresh();
        close();
      } catch {
        setError(m.errors.save);
      }
    });
  }

  return (
    <dialog ref={dialog} aria-labelledby={title} onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (!pending) close();
    }} className="m-auto max-h-[92dvh] w-[min(calc(100vw-1.5rem),28rem)] overflow-hidden rounded-2xl border border-line bg-bg text-ink backdrop:bg-black/50">
      <form onSubmit={save} className="flex max-h-[90dvh] flex-col">
        <h2 id={title} tabIndex={-1} className="outline-none! border-b border-line px-4 py-3 text-lg font-semibold">{habit ? t.edit : t.create}</h2>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
        <fieldset disabled={pending} className="grid min-w-0 grid-cols-2 gap-3 p-4 text-sm font-medium text-muted [&>label]:flex [&>label]:min-w-0 [&>label]:flex-col [&>label]:gap-1 [&_select]:truncate">
          {habit && <input type="hidden" name="id" value={habit.id} />}
          <input type="hidden" name="icon" value={icon} />
          <input type="hidden" name="color" value={color} />
          <div className="col-span-2 flex items-center gap-2">
            <HabitIconPicker icon={icon} color={color} onChange={(next, tint) => { setIcon(next); setColor(tint); }} />
            <input name="name" className="field min-w-0 flex-1" aria-label={t.name} placeholder={t.name} required maxLength={120} defaultValue={habit?.name} />
          </div>
          <div role="group" aria-label={t.direction} className="col-span-2 grid grid-cols-2 rounded-xl border border-line bg-surface p-1">
            <input type="hidden" name="direction" value={direction} />
            {(["build", "limit"] as const).map(key => (
              <button key={key} type="button" aria-pressed={direction === key} onClick={() => setDirection(key)}
                className="min-h-11 cursor-pointer rounded-lg aria-pressed:bg-cat-violet-soft aria-pressed:text-cat-violet">{m.habits[key]}</button>
            ))}
          </div>
          <label className={yesNo ? "col-span-2" : ""}>{t.measure}
            <select className="field" name="measure" value={measure} onChange={event => setMeasure(event.target.value)}>
              {direction === "build" && <option value="yesNo">{t.yesNo}</option>}
              {(["check", "quantity", "duration"] as const).map(key => <option key={key} value={key}>{t[key]}</option>)}
            </select>
          </label>
          {!yesNo && <label>{t.period}
            <select className="field" name="period" defaultValue={habit?.period ?? "day"}>
              {(["day", "week", "month"] as const).map(key => <option key={key} value={key}>{t[key]}</option>)}
            </select>
          </label>}
          {!yesNo && <label className={measure === "check" ? "col-span-2" : ""}>{direction === "limit" ? t.maximum : t.minimum}{suffix}
            <input className="field" name="target" type="number" inputMode={measure === "check" ? "numeric" : "decimal"} required
              min={direction === "limit" ? 0 : measure === "check" ? 1 : 0.001} max="99999999999.999" step={measure === "check" ? 1 : 0.001}
              defaultValue={habit ? Number(habit.target) : 1} />
          </label>}
          {measure === "quantity" && <label>{t.unit}
            <input className="field" name="unit" required maxLength={24} defaultValue={habit?.unit ?? ""} />
          </label>}
          {!yesNo && measure !== "check" ? <label className={measure === "quantity" ? "col-span-2" : ""}>{t.step}{suffix}
            <input className="field" name="step" type="number" inputMode="decimal" min="0.001" max="99999999999.999" step="0.001" required defaultValue={Number(habit?.step ?? 1)} />
          </label> : <input type="hidden" name="step" value="1" />}
          <label className="col-span-2">{t.frequency}
            <select className="field" name="frequency" value={frequency} onChange={event => {
              setFrequency(event.target.value);
              setDays(event.target.value === habit?.frequency ? habit.days : []);
              setError("");
            }}>
              {(["daily", "weekdays", "monthdays", "interval"] as const).map(key => <option key={key} value={key}>{t[key]}</option>)}
            </select>
          </label>
          <input type="hidden" name="days" value={pickDays ? days.join(",") : ""} />
          {pickDays && <div role="group" aria-label={t.frequency} className="col-span-2 grid grid-cols-7 gap-1">
            {Array.from({ length: frequency === "weekdays" ? 7 : 31 }, (_, index) => index + 1).map(day => (
              <button key={day} type="button" aria-pressed={days.includes(day)} className="min-h-11 cursor-pointer rounded-lg bg-surface text-xs aria-pressed:bg-cat-violet aria-pressed:text-bg"
                onClick={() => {
                  setDays(days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b));
                  setError("");
                }}>
                {frequency === "weekdays" ? m.dates.pickerWeekdays[day - 1] : day}
              </button>
            ))}
          </div>}
          {frequency === "interval" ? <label>{t.intervalDays}
            <input className="field" type="number" name="intervalDays" inputMode="numeric" min={1} max={365} required defaultValue={habit?.intervalDays ?? 2} />
          </label> : <input type="hidden" name="intervalDays" value="1" />}
          <div className={frequency === "interval" ? "min-w-0" : "col-span-2"}>
            <DatePickerField name="startDate" label={t.start} title={t.start} value={start} today={today} allowClear={false} onChange={next => next && setStart(next)} />
          </div>
          <label>{t.group}
            <select className="field" name="groupId" defaultValue={habit?.groupId ?? ""}>
              <option value="">{m.categoryPicker.none}</option>
              {data.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <label>{m.labels.category}
            <select className="field" name="categoryId" defaultValue={habit?.categoryId ?? ""}>
              <option value="">{m.categoryPicker.none}</option>
              {data.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className="col-span-2">{m.taskItem.notes}
            <textarea name="notes" className="field block" rows={2} maxLength={10000} defaultValue={habit?.notes ?? ""} />
          </label>
        </fieldset>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-line bg-bg p-3">
          {error && <p className="col-span-2 text-sm text-danger" role="alert">{error}</p>}
          <button type="button" className="button" disabled={pending} onClick={close}>{m.projects.cancel}</button>
          <button type="submit" className="button button-primary" disabled={pending}>{pending ? m.projects.saving : m.projects.save}</button>
        </div>
      </form>
    </dialog>
  );
}

export function NewHabit({ data }: { data: Data }) {
  const [open, setOpen] = useState(false);
  const m = useMessages();
  return <>
    <button type="button" aria-label={m.habitForm.create} onClick={() => setOpen(true)}
      className="grid size-11 cursor-pointer place-items-center rounded-full bg-cat-violet text-2xl text-bg">+</button>
    {open && <HabitForm data={data} close={() => setOpen(false)} />}
  </>;
}
