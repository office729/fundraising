"use server";

import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { inregistreazaAudit } from "@/lib/audit";
import { withOrgFaze } from "@/lib/auth/guard";
import { companies, contacts, prospectareChei } from "@/lib/db/schema";
import { EroareUtilizator, mesajSigur } from "@/lib/erori";
import { getLocale } from "@/lib/i18n/get-locale";
import { COMPANII_UI_DICT } from "@/lib/i18n/dictionaries/companii-ui";
import { PROSPECTARE_DEEP_DICT } from "@/lib/i18n/dictionaries/prospectare-deep-ui";
import { traduEroareProspectare } from "@/lib/i18n/dictionaries/lib-mesaje-ui";
import { grupRol, linkedinSigur, prenumeSiNume, scorDecident, waalaxyTrimite } from "@/lib/prospectare/motor";
import { decripteaza } from "@/lib/secret-box";
import { noteazaInvitatie } from "@/lib/waalaxy-server";

// Trimite în Waalaxy contactele EXISTENTE ale unei firme care au profil LinkedIn și nu au fost încă trimise (lista Companii → „Waalaxy: netrimise”).
// Fiecare persoană merge pe campania rolului ei (din Setări → Prospectare), altfel pe campania implicită; apoi devine „invitat”, iar acceptarea vine prin webhook.
// Doar administratorul (ca filtrul Waalaxy). Apelul către Waalaxy se face în afara tranzacției (withOrgFaze).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PERSOANE = 25;

export type RezultatTrimitereWaalaxy = { ok: boolean; eroare?: string; trimisi: number };

type Persoana = { id: string; nume: string; rol: string | null; linkedin: string };
type Pregatit = { companyId: string; firma: string; persoane: Persoana[]; cheie: string; listaId: string; campanieImplicita: string; campaniiPeGrup: Record<string, string> };
type Extern = { trimisi: { id: string; campanie: string }[]; eroare?: string };

const trimiteFaze = withOrgFaze<[string], Pregatit, Extern, RezultatTrimitereWaalaxy>({
  admin: true,
  pregateste: async (ctx, companyId) => {
    const locale = await getLocale();
    const m = PROSPECTARE_DEEP_DICT[locale].msg;
    const ui = COMPANII_UI_DICT[locale].lista.waalaxy;
    if (!UUID.test(companyId)) return { gata: { ok: false, eroare: ui.faraPersoane, trimisi: 0 } };
    const [firma] = await ctx.db
      .select({ nume: companies.nume })
      .from(companies)
      .where(and(eq(companies.id, companyId), eq(companies.orgId, ctx.orgId), isNull(companies.deletedAt)))
      .limit(1);
    if (!firma) return { gata: { ok: false, eroare: ui.faraPersoane, trimisi: 0 } };
    const randuri = await ctx.db
      .select({ id: contacts.id, nume: contacts.nume, rol: contacts.rol, linkedin: contacts.linkedin })
      .from(contacts)
      .where(and(eq(contacts.companyId, companyId), eq(contacts.orgId, ctx.orgId), isNull(contacts.outreachStare), ne(contacts.consentStatus, "nu"), sql`${contacts.linkedin} ~* 'linkedin\\.com/(in|pub)/'`))
      .limit(MAX_PERSOANE);
    const persoane = randuri.map((r) => ({ ...r, linkedin: linkedinSigur(r.linkedin) })).filter((r) => r.linkedin);
    if (persoane.length === 0) return { gata: { ok: false, eroare: ui.faraPersoane, trimisi: 0 } };

    const [w] = await ctx.db
      .select({ enc: prospectareChei.cheieEnc, setari: prospectareChei.setari })
      .from(prospectareChei)
      .where(and(eq(prospectareChei.orgId, ctx.orgId), eq(prospectareChei.provider, "waalaxy")))
      .limit(1);
    if (!w?.setari?.listaId) throw new EroareUtilizator(m.conecteazaWaalaxy);
    let cheie: string;
    try {
      cheie = decripteaza(w.enc);
    } catch {
      throw new EroareUtilizator(m.waalaxyIlizibila);
    }
    const campaniiPeGrup: Record<string, string> = {};
    for (const g of ["decident", "buget", "csr", "hr"]) if (w.setari[`campanie_${g}`]) campaniiPeGrup[g] = w.setari[`campanie_${g}`];
    return { pregatit: { companyId, firma: firma.nume, persoane, cheie, listaId: w.setari.listaId, campanieImplicita: w.setari.campanieId || "", campaniiPeGrup } };
  },
  extern: async (p): Promise<Extern> => {
    const locale = await getLocale();
    const termen = AbortSignal.timeout(30_000);
    const peCampanie = new Map<string, Persoana[]>();
    for (const c of p.persoane) {
      const grup = grupRol(scorDecident(c.rol ?? "").prioritate);
      const campanie = (grup !== "altul" && p.campaniiPeGrup[grup]) || p.campanieImplicita;
      peCampanie.set(campanie, [...(peCampanie.get(campanie) ?? []), c]);
    }
    const rezultat: Extern = { trimisi: [] };
    for (const [campanie, lista] of peCampanie) {
      const r = await waalaxyTrimite(
        p.cheie,
        {
          listaId: p.listaId,
          campanieId: campanie || undefined,
          prospecti: lista.map((c) => ({ linkedinUrl: c.linkedin, ...prenumeSiNume(c.nume), firma: p.firma, rol: c.rol ?? undefined })),
        },
        (url, init) => fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, termen]) : termen }),
      );
      if (r.ok) rezultat.trimisi.push(...lista.map((c) => ({ id: c.id, campanie })));
      else rezultat.eroare = traduEroareProspectare(r.eroare, locale);
    }
    return rezultat;
  },
  salveaza: async (ctx, p, x) => {
    for (const t of x.trimisi) {
      await noteazaInvitatie(ctx.db, ctx.orgId, { contactId: t.id, companyId: p.companyId, campanie: t.campanie || null });
      await inregistreazaAudit(ctx.db, { orgId: ctx.orgId, actorAppUserId: ctx.userId, actiune: "waalaxy_contact_trimis", entitate: "contact", entitateId: t.id, detalii: { sursa: "lista-companii" } });
    }
    if (x.trimisi.length > 0) {
      revalidatePath(`/${ctx.orgSlug}/crm/companii`);
      revalidatePath(`/${ctx.orgSlug}/crm/decidenti`);
    }
    return { ok: x.trimisi.length > 0, eroare: x.eroare, trimisi: x.trimisi.length };
  },
});

export async function trimiteFirmaInWaalaxyAction(orgSlug: string, companyId: string): Promise<RezultatTrimitereWaalaxy> {
  try {
    return await trimiteFaze(orgSlug, companyId);
  } catch (e) {
    const ui = COMPANII_UI_DICT[await getLocale()].lista.waalaxy;
    return { ok: false, eroare: mesajSigur(e, ui.nuAmPututTrimite, "waalaxy-trimite-firma"), trimisi: 0 };
  }
}
