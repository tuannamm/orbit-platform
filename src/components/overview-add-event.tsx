"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EventForm } from "@/components/event-form";

export function OverviewAddEvent({ today }: { today: string }) {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  function close() {
    setOpen(false);
    button.current?.focus();
  }
  return <div className={open ? "w-full" : ""}>
    <button ref={button} type="button" className="button button-primary" aria-expanded={open} aria-controls={open ? "overview-event-form" : undefined} onClick={() => setOpen(!open)}>{m.overviewAddEvent.addAppointment}</button>
    {open && <div id="overview-event-form" className="mt-3"><EventForm today={today} initialDate={today} onCancel={close} onDone={() => { close(); router.refresh(); }} /></div>}
  </div>;
}
