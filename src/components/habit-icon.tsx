"use client";

import { useRef, useState } from "react";
import { COLOR_KEYS, type ColorKey } from "@/lib/category-colors";
import { useCategoryColorNames } from "./category-label";
import { useMessages } from "@/lib/i18n/provider";
import { X,
  CircleCheck, Droplets, Heart, Pill, Moon, Sun, Apple, Salad, GlassWater, Stethoscope,
  Dumbbell, Bike, Footprints, Activity, Waves, Mountain, Trophy, Timer, Flame, Goal,
  BookOpen, GraduationCap, Languages, CodeXml, Pencil, NotebookPen, Brain, Headphones, Lightbulb, Library,
  Briefcase, Laptop, CalendarDays, Mail, Focus, Clock, ListChecks, AlarmClock, Presentation, Target,
  House, SprayCan, ShowerHead, Shirt, Utensils, CookingPot, Dog, Cat, Flower2, Bed,
  Wallet, PiggyBank, Banknote, Coins, ChartLine, CreditCard, ShoppingCart, Receipt,
  Music, Gamepad2, Clapperboard, Camera, Palette, Guitar, Plane, Mic,
  Cigarette, Beer, Coffee, Smartphone, Tv, Pizza, Candy, Wine,
  Leaf, Trees, Sunrise, HeartHandshake, Smile, BookHeart, Users, Sparkles
} from "lucide-react";

const groups = {
  Health: { "circle-check": CircleCheck, "droplets": Droplets, "heart": Heart, "pill": Pill, "moon": Moon, "sun": Sun, "apple": Apple, "salad": Salad, "glass-water": GlassWater, "stethoscope": Stethoscope },
  Fitness: { "dumbbell": Dumbbell, "bike": Bike, "footprints": Footprints, "activity": Activity, "waves": Waves, "mountain": Mountain, "trophy": Trophy, "timer": Timer, "flame": Flame, "goal": Goal },
  Learning: { "book-open": BookOpen, "graduation-cap": GraduationCap, "languages": Languages, "code-xml": CodeXml, "pencil": Pencil, "notebook-pen": NotebookPen, "brain": Brain, "headphones": Headphones, "lightbulb": Lightbulb, "library": Library },
  Work: { "briefcase": Briefcase, "laptop": Laptop, "calendar-days": CalendarDays, "mail": Mail, "focus": Focus, "clock": Clock, "list-checks": ListChecks, "alarm-clock": AlarmClock, "presentation": Presentation, "target": Target },
  Home: { "house": House, "spray-can": SprayCan, "shower-head": ShowerHead, "shirt": Shirt, "utensils": Utensils, "cooking-pot": CookingPot, "dog": Dog, "cat": Cat, "flower-2": Flower2, "bed": Bed },
  Money: { "wallet": Wallet, "piggy-bank": PiggyBank, "banknote": Banknote, "coins": Coins, "chart-line": ChartLine, "credit-card": CreditCard, "shopping-cart": ShoppingCart, "receipt": Receipt },
  Leisure: { "music": Music, "gamepad-2": Gamepad2, "clapperboard": Clapperboard, "camera": Camera, "palette": Palette, "guitar": Guitar, "plane": Plane, "mic": Mic },
  Limit: { "cigarette": Cigarette, "beer": Beer, "coffee": Coffee, "smartphone": Smartphone, "tv": Tv, "pizza": Pizza, "candy": Candy, "wine": Wine },
  Mindfulness: { "leaf": Leaf, "trees": Trees, "sunrise": Sunrise, "heart-handshake": HeartHandshake, "smile": Smile, "book-heart": BookHeart, "users": Users, "sparkles": Sparkles },
};

const icons = new Map(Object.values(groups).flatMap(group => Object.entries(group).map(([key, Icon]) => [key, <Icon key={key} size={22} aria-hidden="true" />] as const)));

type Selection = { icon: string; color: ColorKey };

export function HabitIcon({ icon, color }: Selection) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: `var(--cat-${color}-soft)`, color: `var(--cat-${color})` }}>
    {icons.get(icon) ?? icons.get("circle-check")}
  </span>;
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
}

export function HabitIconPicker({ icon, color, onChange }: Selection & { onChange: (icon: string, color: ColorKey) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState({ icon, color });
  const [query, setQuery] = useState("");
  const m = useMessages();
  const colors = useCategoryColorNames();
  const labels: Record<string, string> = m.habitIcons;
  const search = normalize(query.trim());
  return <>
    <button type="button" aria-label={labels.choose} className="grid size-11 shrink-0 cursor-pointer place-items-center" onClick={() => {
      setQuery("");
      setChoice({ icon, color });
      dialog.current?.showModal();
    }}><HabitIcon icon={icon} color={color} /></button>
    <dialog ref={dialog} aria-label={labels.choose} onKeyDown={e => e.stopPropagation()}
      className="m-auto w-[min(28rem,calc(100vw-1rem))] rounded-2xl border border-line bg-bg p-0 text-ink backdrop:bg-black/50">
      <div className="flex h-[min(36rem,82dvh)] flex-col gap-3 p-3">
        <div className="flex items-center gap-2">
          <button className="grid size-11 place-items-center" type="button" aria-label={m.nav.close} onClick={() => dialog.current?.close()}><X size={20}/></button>
          <HabitIcon {...choice} />
          <span className="flex-1 text-sm">{labels[choice.icon]}</span>
          <button className="button button-primary" type="button" onClick={() => {
            onChange(choice.icon, choice.color);
            dialog.current?.close();
          }}>{labels.apply}</button>
        </div>
        <div className="grid grid-cols-8">
          {COLOR_KEYS.map(key => <button type="button" key={key} aria-label={colors[key]} aria-pressed={key === choice.color}
            className="grid h-11 cursor-pointer place-items-center" onClick={() => setChoice({ ...choice, color: key })}>
            <span className={`size-5 rounded-full ${key === choice.color ? "outline-2 outline-offset-3" : ""}`} style={{ background: `var(--cat-${key})` }}/>
          </button>)}
        </div>
        <input className="field" type="search" aria-label={labels.search} placeholder={labels.search} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}/>
        <div key={search} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
          {Object.entries(groups).map(([group, items]) => {
            const matches = Object.entries(items).filter(([key]) => normalize([labels[key], key, labels[group]].join(" ")).includes(search));
            return matches.length > 0 && <section key={group}>
              <h3 className="mb-1 text-sm font-medium text-muted">{labels[group]}</h3>
              <div className="grid grid-cols-6 min-[385px]:grid-cols-7">
                {matches.map(([key, Icon]) => <button type="button" key={key} title={labels[key]} aria-label={labels[key]} aria-pressed={choice.icon === key}
                  className="grid h-11 cursor-pointer place-items-center rounded-xl hover:bg-surface-2 aria-pressed:bg-surface-2 aria-pressed:ring-2 aria-pressed:ring-inset" style={{color: `var(--cat-${choice.color})`}}
                  onClick={() => setChoice({ ...choice, icon: key })}><Icon size={22}/></button>)}
              </div>
            </section>;
          })}
        </div>
      </div>
    </dialog>
  </>;
}
