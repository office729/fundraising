"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { useLocale } from "../lib/locale-context";
import { COMPANII_UI_DICT } from "@/lib/i18n/dictionaries/companii-ui";
import { trimiteFirmaInWaalaxyAction } from "./waalaxy-actions";

// Butonul „Trimite în Waalaxy” de pe un rând din lista Companii (filtrul „Waalaxy: netrimise”): trimite persoanele firmei cu profil LinkedIn
// în Waalaxy, pe campania rolului lor. După trimitere firma iese din listă (devine „trimisă”).
export function WaalaxyButon({ companyId, persoane }: { companyId: string; persoane: number }) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const router = useRouter();
  const ui = COMPANII_UI_DICT[useLocale()].lista.waalaxy;
  const [stare, setStare] = useState<"gata" | "trimite" | "trimis">("gata");
  const [eroare, setEroare] = useState<string | null>(null);

  async function trimite(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (stare !== "gata") return;
    setStare("trimite");
    setEroare(null);
    const r = await trimiteFirmaInWaalaxyAction(orgSlug, companyId);
    if (r.trimisi > 0) {
      setStare("trimis");
      if (r.eroare) setEroare(r.eroare);
      router.refresh();
    } else {
      setStare("gata");
      setEroare(r.eroare ?? ui.nuAmPututTrimite);
    }
  }

  return (
    <span onClick={(e) => e.stopPropagation()} className="pointer-events-auto inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={trimite}
        disabled={stare !== "gata"}
        title={ui.titluButon}
        className="rounded-[var(--ci-radius-btn)] bg-[var(--ci-primary)] px-2.5 py-1 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
      >
        {stare === "trimite" ? ui.seTrimite : stare === "trimis" ? ui.trimis : ui.buton(persoane)}
      </button>
      {eroare && <span className="max-w-[260px] text-right text-[11px] text-[var(--ci-red)]">{eroare}</span>}
    </span>
  );
}
