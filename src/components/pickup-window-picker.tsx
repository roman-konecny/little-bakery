"use client";

import { useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import type { PickupWeek, PickupWindow } from "@/lib/domain";
import { Button } from "./ui/button";

type DraftWindow = PickupWindow & { id: number };

export function WeeklyPickupHours({ initial, weekdays, maximum }: {
  initial: PickupWeek; weekdays: string[]; maximum: number;
}) {
  const [week, setWeek] = useState(() => weekdays.map((name, index) => {
    const day = index + 1;
    const saved = initial.find(entry => entry.day === day);
    return { day, name, enabled: Boolean(saved), windows: saved?.windows.map((window, id) => ({ ...window, id })) ?? [] };
  }));
  const [expanded, setExpanded] = useState<number[]>([initial[0].day]);

  function reveal(day: number) {
    setExpanded(current => current.includes(day) ? current : [...current, day]);
  }

  function toggleDay(day: number, enabled: boolean) {
    setWeek(current => current.map(entry => {
      if (entry.day !== day) return entry;
      const template = current.find(candidate => candidate.enabled && candidate.windows.length)?.windows;
      const windows = entry.windows.length ? entry.windows : (template ?? [{ id: 0, start: "", end: "" }]);
      return { ...entry, enabled, windows };
    }));
    if (enabled) reveal(day);
    else setExpanded(current => current.filter(value => value !== day));
  }

  function updateWindows(day: number, update: (windows: DraftWindow[]) => DraftWindow[]) {
    setWeek(current => current.map(entry => entry.day === day ? { ...entry, windows: update(entry.windows) } : entry));
  }

  return <fieldset className="settings-week">
    <legend>Otevírací dny a časy vyzvednutí</legend>
    {week.map(entry => {
      const open = expanded.includes(entry.day);
      const summary = entry.windows.filter(window => window.start && window.end)
        .map(window => window.start + "–" + window.end).join(" · ");
      return <div key={entry.day} className="settings-weekday">
        <div className="settings-weekday-header">
          <label className="check"><input type="checkbox" name="day" value={entry.day} checked={entry.enabled}
            onChange={event => toggleDay(entry.day, event.target.checked)} />{entry.name}</label>
          {entry.enabled ? <Button className="settings-hours-toggle" aria-label={"Upravit časy – " + entry.name}
            aria-expanded={open} aria-controls={"hours-" + entry.day}
            onClick={() => setExpanded(current => open ? current.filter(day => day !== entry.day) : [...current, entry.day])}>
            {summary || "Nastavit časy"} <ChevronDown size={16} aria-hidden />
          </Button> : <span className="settings-day-closed">Zavřeno</span>}
        </div>
        {entry.enabled && <div role="group" aria-label={"Časy vyzvednutí – " + entry.name} className="settings-windows" id={"hours-" + entry.day}
          hidden={!open} onInvalid={event => { event.currentTarget.hidden = false; reveal(entry.day); }}>
          {entry.windows.map((window, index) => <div className="settings-window" key={window.id}>
            <label>Od<input type="time" name={"windowStart:" + entry.day} aria-label={"Od – začátek okna " + (index + 1)} required
              value={window.start} onChange={event => {
                const start = event.currentTarget.value;
                updateWindows(entry.day, current => current.map(row => row.id === window.id ? { ...row, start } : row));
              }} /></label>
            <label>Do<input type="time" name={"windowEnd:" + entry.day} aria-label={"Do – konec okna " + (index + 1)} required
              min={window.start || undefined} value={window.end} onChange={event => {
                const end = event.currentTarget.value;
                updateWindows(entry.day, current => current.map(row => row.id === window.id ? { ...row, end } : row));
              }} /></label>
            <Button className="ops-icon-button" aria-label={"Odebrat okno " + (index + 1)} disabled={entry.windows.length === 1}
              onClick={() => updateWindows(entry.day, current => current.length === 1 ? current : current.filter(row => row.id !== window.id))}>
              <X size={17} aria-hidden />
            </Button>
          </div>)}
          <Button className="ops-button quiet settings-add-window" disabled={entry.windows.length >= maximum}
            onClick={() => updateWindows(entry.day, current => {
              if (current.length >= maximum) return current;
              const latest = current.reduce((latest, window) => window.end > latest ? window.end : latest, "");
              const id = Math.max(...current.map(window => window.id)) + 1;
              return [...current, { id, start: latest === "23:59" ? "" : latest, end: "" }];
            })}>
            <Plus size={16} aria-hidden /> Přidat časové okno
          </Button>
        </div>}
      </div>;
    })}
  </fieldset>;
}
