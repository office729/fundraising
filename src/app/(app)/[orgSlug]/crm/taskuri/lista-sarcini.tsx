"use client";

import { Check, CalendarClock, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { segmentFirma } from "@/lib/id-scurt";
import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";
import { ETICHETE_TIP_SARCINA, grupSarcina, ziuaPeste, type TipSarcina } from "@/lib/sarcini";

import { useLocale } from "../lib/locale-context";
import { amanaSarcina, seteazaStareSarcina, stergeSarcina, type RandSarcina } from "./actions";

const buton = "flex h-8 w-8 items-center justify-center rounded-[var(--ci-radius-btn)] text-[var(--ci-text-muted)] hover:bg-[var(--ci-surface-2)] hover:text-[var(--ci-text)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none disabled:opacity-50";

// Rândurile de sarcini, cu bifare, amânare și ștergere. `azi` vine de la server (ziua din România), ca „întârziată” să nu depindă de ceasul browserului.
export function ListaSarcini({ sarcini, azi, faraFirma = false }: { sarcini: RandSarcina[]; azi: string; faraFirma?: boolean }) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const router = useRouter();
  const locale = useLocale();
  const d = SARCINI_DICT[locale];
  const [inLucru, setInLucru] = useState<string | null>(null);
  const [eroare, setEroare] = useState("");

  async function ruleaza(id: string, actiune: () => Promise<{ error: string | null }>) {
    setInLucru(id);
    setEroare("");
    try {
      const r = await actiune();
      if (r.error) setEroare(r.error);
      router.refresh();
    } catch {
      setEroare(d.erori.generala);
    } finally {
      setInLucru(null);
    }
  }

  const data = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale === "ro" ? "ro-RO" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <>
      {eroare && (
        <p role="alert" className="px-4 pt-3 text-[12.5px] text-[var(--ci-red)]">
          {eroare}
        </p>
      )}
      <ul className="divide-y divide-[var(--ci-border)]">
        {sarcini.map((s) => {
          const grup = grupSarcina(s, azi);
          const facuta = grup === "facuta";
          return (
            <li key={s.id} className="flex items-start gap-3 px-4 py-3">
              <button
                type="button"
                onClick={() => ruleaza(s.id, () => seteazaStareSarcina(orgSlug, s.id, !facuta))}
                disabled={inLucru === s.id}
                title={facuta ? d.redeschide : d.marcheazaFacuta}
                aria-label={facuta ? d.redeschide : d.marcheazaFacuta}
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${facuta ? "border-[var(--ci-green)] bg-[var(--ci-green)] text-white" : "border-[var(--ci-border)] hover:border-[var(--ci-green)]"}`}
              >
                {facuta && <Check className="h-3 w-3" aria-hidden />}
              </button>
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] font-semibold ${facuta ? "text-[var(--ci-text-faint)] line-through" : "text-[var(--ci-text)]"}`}>{s.titlu}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-[var(--ci-text-muted)]">
                  <span className={grup === "intarziata" ? "font-semibold text-[var(--ci-red)]" : grup === "azi" ? "font-semibold text-[var(--ci-amber)]" : ""}>
                    {data(s.scadenta)}
                    {s.ora ? `, ${s.ora}` : ""}
                    {grup === "intarziata" ? ` · ${d.intarziata}` : grup === "azi" ? ` · ${d.azi}` : ""}
                  </span>
                  <span>· {ETICHETE_TIP_SARCINA[locale][s.tip as TipSarcina] ?? s.tip}</span>
                  {!faraFirma && s.companyId && s.firma && (
                    <Link prefetch={false} href={`/${orgSlug}/crm/companii/${segmentFirma(s.firma, s.companyId)}`} className="font-medium text-[var(--ci-primary)] hover:underline">
                      · {s.firma}
                    </Link>
                  )}
                  {s.contact && <span>· {s.contact}{s.contactTelefon ? ` (${s.contactTelefon})` : ""}</span>}
                  {s.responsabil && <span>· {s.responsabil}</span>}
                </p>
                {s.nota && <p className="mt-1 text-[12px] whitespace-pre-wrap text-[var(--ci-text-muted)]">{s.nota}</p>}
              </div>
              <div className="flex shrink-0 items-center">
                {facuta ? (
                  <button type="button" className={buton} disabled={inLucru === s.id} title={d.redeschide} aria-label={d.redeschide} onClick={() => ruleaza(s.id, () => seteazaStareSarcina(orgSlug, s.id, false))}>
                    <RotateCcw className="h-4 w-4" aria-hidden />
                  </button>
                ) : (
                  <button type="button" className={buton} disabled={inLucru === s.id} title={d.amana} aria-label={d.amana} onClick={() => ruleaza(s.id, () => amanaSarcina(orgSlug, s.id, ziuaPeste(s.scadenta > azi ? s.scadenta : azi, 7)))}>
                    <CalendarClock className="h-4 w-4" aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  className={buton}
                  disabled={inLucru === s.id}
                  title={d.sterge}
                  aria-label={d.sterge}
                  onClick={() => {
                    if (window.confirm(d.confirmaStergerea)) ruleaza(s.id, () => stergeSarcina(orgSlug, s.id));
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
