"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { grilaLuna, lunaDinParametru, lunaVecina } from "@/lib/calendar-fundraising";
import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";

import { useLocale } from "../lib/locale-context";
import { FereastraSarcina } from "./programeaza";

const ZILE: Record<"ro" | "en", string[]> = { ro: ["Lu", "Ma", "Mi", "Jo", "Vi", "Sâ", "Du"], en: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] };

// Calendarul de programare de pe fișa firmei: un clic pe o zi deschide „programează” cu data aceea (tip, oră, persoană de contact, responsabil, notă).
// Zilele cu sarcini deschise au un punct.
export function CalendarFirma({ firma, azi, zileCuSarcini }: { firma: { id: string; nume: string }; azi: string; zileCuSarcini: string[] }) {
  const locale = useLocale();
  const d = SARCINI_DICT[locale];
  const [luna, setLuna] = useState(() => lunaDinParametru(undefined, azi));
  const [ziAleasa, setZiAleasa] = useState<string | null>(null);
  const grila = grilaLuna(luna.an, luna.luna, azi);
  const ocupate = new Set(zileCuSarcini);
  const titluLuna = new Date(Date.UTC(luna.an, luna.luna - 1, 1)).toLocaleDateString(locale === "ro" ? "ro-RO" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const schimba = (pas: number) => setLuna(lunaDinParametru(lunaVecina(luna.an, luna.luna, pas), azi));
  const dataLunga = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale === "ro" ? "ro-RO" : "en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const sageata = "flex h-7 w-7 items-center justify-center rounded-md text-[var(--ci-text-muted)] hover:bg-[var(--ci-surface-2)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none";

  return (
    <div className="p-3">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => schimba(-1)} className={sageata} aria-label={d.lunaAnterioara}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <span className="text-[13px] font-semibold text-[var(--ci-text)] capitalize">{titluLuna}</span>
        <button type="button" onClick={() => schimba(1)} className={sageata} aria-label={d.lunaUrmatoare}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[var(--ci-text-faint)]">
        {ZILE[locale].map((z) => (
          <span key={z} className="py-1">
            {z}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {grila.saptamani.flat().map((z) =>
          z.inLuna ? (
            <button
              key={z.data}
              type="button"
              onClick={() => setZiAleasa(z.data)}
              aria-label={`${d.programeaza}: ${dataLunga(z.data)}`}
              aria-current={z.azi ? "date" : undefined}
              className={`relative flex h-8 items-center justify-center rounded-md text-[12px] tabular-nums hover:bg-[var(--ci-primary-soft)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none ${
                z.azi ? "bg-[var(--ci-primary)] font-bold text-white hover:bg-[var(--ci-primary)]" : z.data < azi ? "text-[var(--ci-text-faint)]" : "text-[var(--ci-text)]"
              }`}
            >
              {Number(z.data.slice(8, 10))}
              {ocupate.has(z.data) && <span className={`absolute bottom-0.5 h-1 w-1 rounded-full ${z.azi ? "bg-white" : "bg-[var(--ci-primary)]"}`} aria-hidden />}
            </button>
          ) : (
            <span key={z.data} />
          ),
        )}
      </div>
      <p className="mt-2 text-[11.5px] text-[var(--ci-text-faint)]">{d.calendarAjutor}</p>
      {ziAleasa && <FereastraSarcina firma={firma} dataInitiala={ziAleasa} titlu={d.programeazaPentru(firma.nume)} onClose={() => setZiAleasa(null)} />}
    </div>
  );
}
