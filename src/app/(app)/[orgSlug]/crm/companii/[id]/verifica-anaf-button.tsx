"use client";

import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "../../components/ui/button";
import { formatDataOra } from "../../lib/format";
import { useLocale } from "../../lib/locale-context";
import { COMPANII_UI_DICT } from "@/lib/i18n/dictionaries/companii-ui";
import { verificaAnaf } from "../actions";

// Buton „Verifică ANAF" din tabul Financiar — cere datele reale (stare
// fiscală + ultimul bilanț) de la ANAF și le scrie pe firmă (vezi
// companii/actions.ts → verificaAnaf). Scorul de „Mărime & profitabilitate"
// de pe fișă se actualizează singur, fără nimic altceva de schimbat.
export function VerificaAnafButton({
  companyId,
  cui,
  anafActiv,
  anafVerificatLa,
  anBilant,
}: {
  companyId: string;
  cui: string | null;
  anafActiv: boolean | null;
  anafVerificatLa: string | null;
  anBilant: number | null;
}) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const ui = COMPANII_UI_DICT[useLocale()].financiar;
  const router = useRouter();
  const [seVerifica, setSeVerifica] = useState(false);
  const [eroare, setEroare] = useState("");
  const [cuiScris, setCuiScris] = useState("");
  const [deConfirmat, setDeConfirmat] = useState("");
  const [indisponibil, setIndisponibil] = useState(false);
  // „Fără bilanț” se vede și după reîncărcare: firmă verificată, dar fără niciun an de bilanț.
  const faraBilant = !indisponibil && Boolean(anafVerificatLa) && anBilant == null;

  async function verifica(confirmat = false) {
    setSeVerifica(true);
    setEroare("");
    setDeConfirmat("");
    setIndisponibil(false);
    try {
      const r = await verificaAnaf(orgSlug, companyId, cui ? undefined : cuiScris, confirmat);
      if (r.error) setEroare(r.error);
      else if (r.confirmaNume) setDeConfirmat(r.confirmaNume);
      else {
        setIndisponibil(r.bilantIndisponibil === true);
        router.refresh();
      }
    } finally {
      setSeVerifica(false);
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[var(--ci-radius-card)] border border-[var(--ci-border)] bg-[var(--ci-surface-2)] px-3.5 py-3">
      {!cui && (
        <label className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ci-text-muted)]">
          {ui.cuiEticheta}
          <input
            value={cuiScris}
            onChange={(e) => setCuiScris(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && cuiScris.trim()) verifica();
            }}
            inputMode="numeric"
            placeholder={ui.cuiExemplu}
            className="w-36 rounded-[var(--ci-radius-btn)] border border-[var(--ci-border)] bg-[var(--ci-surface)] px-2.5 py-1.5 text-[13px] text-[var(--ci-text)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none"
          />
        </label>
      )}
      <Button variant="secondary" size="sm" onClick={() => verifica()} loading={seVerifica} disabled={!cui && !cuiScris.trim()}>
        <RefreshCw className="h-3.5 w-3.5" /> {ui.verificaAnaf}
      </Button>
      {!cui && !deConfirmat && !eroare && <span className="text-[12px] text-[var(--ci-text-faint)]">{ui.completeazaCui}</span>}
      {deConfirmat && (
        <span className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--ci-text)]">
          {ui.confirmaNume(deConfirmat)}
          <Button variant="secondary" size="sm" onClick={() => verifica(true)}>
            {ui.daFoloseste}
          </Button>
          <button type="button" onClick={() => setDeConfirmat("")} className="text-[12px] font-medium text-[var(--ci-text-muted)] underline">
            {ui.nuEAceeasi}
          </button>
        </span>
      )}
      {faraBilant && <span className="basis-full text-[12px] text-[var(--ci-text-muted)]">{ui.faraBilant}</span>}
      {indisponibil && <span className="basis-full text-[12px] text-[var(--ci-amber)]">{ui.bilantIndisponibil}</span>}
      {anafVerificatLa && (
        <span className="flex items-center gap-1.5 text-[12px] text-[var(--ci-text-muted)]">
          {anafActiv ? (
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--ci-green)]" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 text-[var(--ci-red)]" />
          )}
          {anafActiv ? ui.activa : ui.inactiva} · {ui.verificat(formatDataOra(anafVerificatLa))}
        </span>
      )}
      {!eroare && !anafVerificatLa && cui && (
        <span className="flex items-center gap-1.5 text-[12px] text-[var(--ci-text-faint)]">
          <CheckCircle2 className="h-3.5 w-3.5" /> {ui.aduceDate}
        </span>
      )}
      {eroare && <span className="text-[12px] text-[var(--ci-red)]">{eroare}</span>}
    </div>
  );
}
