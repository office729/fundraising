"use server";

import { and, asc, desc, eq, isNull, lte, sql } from "drizzle-orm";

import { withOrgSession, type OrgContext } from "@/lib/auth/guard";
import { patternLike, sqlFaraDiacritice } from "@/lib/cautare";
import { appUsers, companies, contacts, memberships, sarcini } from "@/lib/db/schema";
import { aziBucuresti } from "@/lib/granturi/stari";
import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";
import { getLocale } from "@/lib/i18n/get-locale";
import { esteData, esteUuidSarcina, valideazaSarcina } from "@/lib/sarcini";

export type RezultatSarcina = { error: string | null };

export type RandSarcina = {
  id: string;
  tip: string;
  titlu: string;
  nota: string | null;
  scadenta: string;
  ora: string | null;
  stare: string;
  companyId: string | null;
  firma: string | null;
  contact: string | null;
  contactTelefon: string | null;
  responsabil: string | null;
};

const erori = async () => SARCINI_DICT[await getLocale()].erori;

const coloane = {
  id: sarcini.id,
  tip: sarcini.tip,
  titlu: sarcini.titlu,
  nota: sarcini.nota,
  scadenta: sarcini.scadenta,
  ora: sarcini.ora,
  stare: sarcini.stare,
  companyId: sarcini.companyId,
  firma: companies.nume,
  contact: contacts.nume,
  contactTelefon: contacts.telefon,
  responsabil: sql<string | null>`coalesce(${appUsers.name}, ${appUsers.email})`,
};

function lista(ctx: OrgContext) {
  return ctx.db
    .select(coloane)
    .from(sarcini)
    .leftJoin(companies, eq(companies.id, sarcini.companyId))
    .leftJoin(contacts, eq(contacts.id, sarcini.contactId))
    .leftJoin(appUsers, eq(appUsers.id, sarcini.responsabilId));
}

// Sarcinile firmei sterse (deleted_at) nu se arată nicăieri.
const firmaVie = sql`(${sarcini.companyId} is null or ${companies.deletedAt} is null)`;

export const listeazaSarcini = withOrgSession(async (ctx, filtru: { vedere?: string; doarMele?: boolean; companyId?: string }): Promise<RandSarcina[]> => {
  const azi = aziBucuresti();
  const cond = [eq(sarcini.orgId, ctx.orgId), firmaVie];
  const v = filtru?.vedere ?? "toate";
  if (v === "facute") cond.push(eq(sarcini.stare, "facuta"));
  else if (v !== "tot") cond.push(eq(sarcini.stare, "deschisa"));
  if (v === "intarziate") cond.push(sql`${sarcini.scadenta} < ${azi}`);
  else if (v === "azi") cond.push(eq(sarcini.scadenta, azi));
  else if (v === "programate") cond.push(sql`${sarcini.scadenta} > ${azi}`);
  if (filtru?.doarMele) cond.push(eq(sarcini.responsabilId, ctx.userId));
  if (filtru?.companyId) {
    if (!esteUuidSarcina(filtru.companyId)) return [];
    cond.push(eq(sarcini.companyId, filtru.companyId));
  }
  const q = lista(ctx).where(and(...cond));
  return v === "facute" ? q.orderBy(desc(sarcini.facutaLa)).limit(200) : q.orderBy(asc(sarcini.scadenta), asc(sarcini.ora), asc(sarcini.createdAt)).limit(300);
});

// Ce apare în clopoțel: sarcinile deschise de azi sau întârziate, ale utilizatorului curent ori fără responsabil.
export const sarciniDeAnuntat = withOrgSession(async (ctx): Promise<RandSarcina[]> => {
  return lista(ctx)
    .where(and(eq(sarcini.orgId, ctx.orgId), firmaVie, eq(sarcini.stare, "deschisa"), lte(sarcini.scadenta, aziBucuresti()), sql`(${sarcini.responsabilId} is null or ${sarcini.responsabilId} = ${ctx.userId})`))
    .orderBy(asc(sarcini.scadenta), asc(sarcini.ora))
    .limit(50);
});

export type OptiuniSarcina = { euId: string; responsabili: { id: string; nume: string }[]; contacte: { id: string; nume: string }[] };

export const optiuniSarcina = withOrgSession(async (ctx, companyId: string | null): Promise<OptiuniSarcina> => {
  const responsabili = await ctx.db
    .select({ id: appUsers.id, nume: sql<string>`coalesce(${appUsers.name}, ${appUsers.email})` })
    .from(memberships)
    .innerJoin(appUsers, eq(appUsers.id, memberships.userId))
    .where(eq(memberships.orgId, ctx.orgId));
  const persoane = esteUuidSarcina(companyId)
    ? await ctx.db.select({ id: contacts.id, nume: contacts.nume }).from(contacts).where(and(eq(contacts.orgId, ctx.orgId), eq(contacts.companyId, companyId))).orderBy(asc(contacts.nume)).limit(100)
    : [];
  return { euId: ctx.userId, responsabili, contacte: persoane };
});

export const cautaFirmePentruSarcina = withOrgSession(async (ctx, q: string): Promise<{ id: string; nume: string }[]> => {
  const text = String(q ?? "").trim().slice(0, 80);
  if (text.length < 2) return [];
  return ctx.db
    .select({ id: companies.id, nume: companies.nume })
    .from(companies)
    .where(and(eq(companies.orgId, ctx.orgId), isNull(companies.deletedAt), sql`${sqlFaraDiacritice(companies.nume)} like ${patternLike(text)}`))
    .orderBy(asc(companies.nume))
    .limit(8);
});

export const creeazaSarcina = withOrgSession(async (ctx, input: unknown): Promise<RezultatSarcina> => {
  const m = await erori();
  const v = valideazaSarcina(input);
  if (!v.ok) return { error: m[v.motiv] };
  const s = v.sarcina;
  if (s.companyId) {
    const [f] = await ctx.db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, s.companyId), eq(companies.orgId, ctx.orgId), isNull(companies.deletedAt))).limit(1);
    if (!f) return { error: m.firma };
  }
  if (s.contactId) {
    const [c] = await ctx.db.select({ companyId: contacts.companyId }).from(contacts).where(and(eq(contacts.id, s.contactId), eq(contacts.orgId, ctx.orgId))).limit(1);
    if (!c || c.companyId !== s.companyId) s.contactId = null;
  }
  if (s.responsabilId) {
    const [membru] = await ctx.db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.userId, s.responsabilId))).limit(1);
    if (!membru) s.responsabilId = null;
  }
  await ctx.db.insert(sarcini).values({ ...s, orgId: ctx.orgId, responsabilId: s.responsabilId ?? ctx.userId, creatDe: ctx.userId });
  // Firma la care s-a programat ceva intră la „lucrate recent”.
  if (s.companyId) await ctx.db.update(companies).set({ updatedBy: ctx.userId }).where(and(eq(companies.id, s.companyId), eq(companies.orgId, ctx.orgId)));
  return { error: null };
});

export const seteazaStareSarcina = withOrgSession(async (ctx, id: string, facuta: boolean): Promise<RezultatSarcina> => {
  const m = await erori();
  if (!esteUuidSarcina(id)) return { error: m.negasita };
  const r = await ctx.db
    .update(sarcini)
    .set({ stare: facuta === true ? "facuta" : "deschisa", facutaLa: facuta === true ? new Date() : null })
    .where(and(eq(sarcini.id, id), eq(sarcini.orgId, ctx.orgId)))
    .returning({ id: sarcini.id });
  return { error: r[0] ? null : m.negasita };
});

export const amanaSarcina = withOrgSession(async (ctx, id: string, scadenta: string): Promise<RezultatSarcina> => {
  const m = await erori();
  if (!esteUuidSarcina(id)) return { error: m.negasita };
  if (!esteData(scadenta)) return { error: m.data };
  const r = await ctx.db.update(sarcini).set({ scadenta }).where(and(eq(sarcini.id, id), eq(sarcini.orgId, ctx.orgId))).returning({ id: sarcini.id });
  return { error: r[0] ? null : m.negasita };
});

export const stergeSarcina = withOrgSession(async (ctx, id: string): Promise<RezultatSarcina> => {
  const m = await erori();
  if (!esteUuidSarcina(id)) return { error: m.negasita };
  const r = await ctx.db.delete(sarcini).where(and(eq(sarcini.id, id), eq(sarcini.orgId, ctx.orgId))).returning({ id: sarcini.id });
  return { error: r[0] ? null : m.negasita };
});
