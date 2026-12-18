// Marcajele rapide de pe fiecare firmă din CRM → Companii: inimă = „am sunat”, stea = „nu vrea contactată”, cerc = „nu am contactul decidentului de sponsorizări”.
// Se păstrează în companies.extra.marcaje, fiecare cu momentul marcării (ISO); lipsa cheii = nebifat. Fără importuri externe (se testează direct).

export const MARCAJE_CONTACT = ["sunat", "refuz", "faraDecident"] as const;
export type MarcajContact = (typeof MARCAJE_CONTACT)[number];
export const esteMarcajContact = (x: unknown): x is MarcajContact => typeof x === "string" && (MARCAJE_CONTACT as readonly string[]).includes(x);

export type StareMarcaje = Record<MarcajContact, string | null>;

// Citește marcajele din câmpul extra al firmei; orice altceva decât o dată validă înseamnă nebifat.
export function citesteMarcaje(extra: unknown): StareMarcaje {
  const m = (extra && typeof extra === "object" ? (extra as { marcaje?: unknown }).marcaje : null) as Record<string, unknown> | null | undefined;
  const data = (k: MarcajContact) => {
    const v = m && typeof m === "object" ? m[k] : null;
    return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null;
  };
  return { sunat: data("sunat"), refuz: data("refuz"), faraDecident: data("faraDecident") };
}

export const TEXTE_MARCAJE: Record<"ro" | "en", Record<MarcajContact, { bifat: string; nebifat: string }>> = {
  ro: {
    sunat: { nebifat: "Marchează: am sunat", bifat: "Am sunat (clic ca să scoți)" },
    refuz: { nebifat: "Marchează: nu vrea contactată", bifat: "Nu vrea contactată (clic ca să scoți)" },
    faraDecident: { nebifat: "Marchează: nu am contactul decidentului de sponsorizări", bifat: "Nu am contactul decidentului de sponsorizări (clic ca să scoți)" },
  },
  en: {
    sunat: { nebifat: "Mark: called", bifat: "Called (click to remove)" },
    refuz: { nebifat: "Mark: does not want to be contacted", bifat: "Does not want to be contacted (click to remove)" },
    faraDecident: { nebifat: "Mark: no contact for the sponsorship decision-maker", bifat: "No contact for the sponsorship decision-maker (click to remove)" },
  },
};
