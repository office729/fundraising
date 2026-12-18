"use client";

import { Circle, Heart, Star } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { MARCAJE_CONTACT, TEXTE_MARCAJE, type MarcajContact } from "@/lib/companii-marcaje";

import { useLocale } from "../lib/locale-context";
import { comutaContactFirma } from "./actions";

const ICON = { sunat: Heart, refuz: Star, faraDecident: Circle } as const;
const CULOARE: Record<MarcajContact, string> = { sunat: "var(--ci-red)", refuz: "var(--ci-amber)", faraDecident: "var(--ci-primary)" };

// Cele trei marcaje rapide ale unei firme. Stau peste linkul întins pe tot rândul, deci clicul pe ele nu deschide fișa (z-10 + preventDefault).
// Se bifează optimist și se revine la starea veche dacă salvarea nu reușește.
export function MarcajeContact({ companyId, initial }: { companyId: string; initial: Record<MarcajContact, boolean> }) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const router = useRouter();
  const locale = useLocale();
  const texte = TEXTE_MARCAJE[locale];
  const [stare, setStare] = useState(initial);
  const [seSalveaza, setSeSalveaza] = useState<MarcajContact | null>(null);

  async function comuta(e: React.MouseEvent, marcaj: MarcajContact) {
    e.stopPropagation();
    e.preventDefault();
    const activ = !stare[marcaj];
    setStare((s) => ({ ...s, [marcaj]: activ }));
    setSeSalveaza(marcaj);
    try {
      const r = await comutaContactFirma(orgSlug, companyId, marcaj, activ);
      if (r.error) setStare((s) => ({ ...s, [marcaj]: !activ }));
      else router.refresh();
    } catch {
      setStare((s) => ({ ...s, [marcaj]: !activ }));
    } finally {
      setSeSalveaza(null);
    }
  }

  return (
    <span className="relative z-10 inline-flex shrink-0 items-center gap-0.5">
      {MARCAJE_CONTACT.map((m) => {
        const Icon = ICON[m];
        const bifat = stare[m];
        const titlu = texte[m][bifat ? "bifat" : "nebifat"];
        return (
          <button
            key={m}
            type="button"
            onClick={(e) => comuta(e, m)}
            disabled={seSalveaza === m}
            title={titlu}
            aria-label={titlu}
            aria-pressed={bifat}
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--ci-surface-2)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none disabled:opacity-60"
          >
            <Icon className="h-4 w-4" aria-hidden fill={bifat ? CULOARE[m] : "none"} stroke={bifat ? CULOARE[m] : "var(--ci-text-faint)"} />
          </button>
        );
      })}
    </span>
  );
}
