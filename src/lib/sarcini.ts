// Regulile sarcinilor (funcții pure, fără importuri externe, testate direct): tipuri, etichete, validarea unei sarcini noi și gruparea pe termene.

export const TIPURI_SARCINA = ["followup", "apel", "email", "intalnire", "altceva"] as const;
export type TipSarcina = (typeof TIPURI_SARCINA)[number];
export const esteTipSarcina = (x: unknown): x is TipSarcina => typeof x === "string" && (TIPURI_SARCINA as readonly string[]).includes(x);

export const ETICHETE_TIP_SARCINA: Record<"ro" | "en", Record<TipSarcina, string>> = {
  ro: { followup: "Follow-up", apel: "Apel", email: "Email", intalnire: "Întâlnire", altceva: "Altceva" },
  en: { followup: "Follow-up", apel: "Call", email: "Email", intalnire: "Meeting", altceva: "Other" },
};

export const MAX_TITLU = 160;
export const MAX_NOTA = 2000;

export type SarcinaNoua = {
  tip: TipSarcina;
  titlu: string;
  nota: string | null;
  scadenta: string; // AAAA-LL-ZZ
  ora: string | null; // HH:MM
  companyId: string | null;
  contactId: string | null;
  responsabilId: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esteUuidSarcina = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

export function esteData(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x && x >= "2000-01-01" && x <= "2100-12-31";
}

export type RezultatSarcina = { ok: true; sarcina: SarcinaNoua } | { ok: false; motiv: "titlu" | "data" | "ora" };

// Curăță ce vine din formular. Id-urile strâmbe devin „fără” (serverul verifică apoi că cele valide chiar există în organizație).
export function valideazaSarcina(input: unknown): RezultatSarcina {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "");
  const titlu = text(i.titlu, MAX_TITLU);
  if (!titlu) return { ok: false, motiv: "titlu" };
  if (!esteData(i.scadenta)) return { ok: false, motiv: "data" };
  const ora = typeof i.ora === "string" ? i.ora.trim() : "";
  if (ora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(ora)) return { ok: false, motiv: "ora" };
  return {
    ok: true,
    sarcina: {
      tip: esteTipSarcina(i.tip) ? i.tip : "followup",
      titlu,
      nota: text(i.nota, MAX_NOTA) || null,
      scadenta: i.scadenta,
      ora: ora || null,
      companyId: esteUuidSarcina(i.companyId) ? i.companyId : null,
      contactId: esteUuidSarcina(i.contactId) ? i.contactId : null,
      responsabilId: esteUuidSarcina(i.responsabilId) ? i.responsabilId : null,
    },
  };
}

// Data de peste `zile` zile față de `azi` (AAAA-LL-ZZ), pentru butoanele „Mâine”, „În 3 zile”, „Săptămâna viitoare”.
export function ziuaPeste(azi: string, zile: number): string {
  const d = new Date(`${azi}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + zile);
  return d.toISOString().slice(0, 10);
}

export type GrupSarcina = "intarziata" | "azi" | "programata" | "facuta";

export function grupSarcina(s: { stare: string; scadenta: string }, azi: string): GrupSarcina {
  if (s.stare === "facuta") return "facuta";
  if (s.scadenta < azi) return "intarziata";
  return s.scadenta === azi ? "azi" : "programata";
}
