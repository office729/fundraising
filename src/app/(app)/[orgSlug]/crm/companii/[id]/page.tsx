import { Award, Building2, FileText, Mail } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { requireOrgAccess } from "@/lib/auth/guard";
import { areModul } from "@/lib/billing/packages";
import { pachetPentruModule } from "@/lib/billing/trial";
import { ModulBlocatInline } from "../../components/modul-blocat-inline";
import { Badge, type StatusTone } from "../../components/ui/badge";
import { Breadcrumb } from "../../components/ui/breadcrumb";
import { Card } from "../../components/ui/card";
import { formatData, formatDataRelativa } from "../../lib/format";
import { getLocale } from "@/lib/i18n/get-locale";
import { COMPANII_DICT } from "@/lib/i18n/dictionaries/companii";
import { COMPANII_UI_DICT, intlLocale } from "@/lib/i18n/dictionaries/companii-ui";
import { getCaiCalde } from "../cai-calde";
import { DecidentiCard } from "./decidenti-card";
import { getStareProspectare } from "./prospectare-actions";
import { getCompaniiSimilare, getCompanieDetaliu } from "../queries";
import { CaiCaldeCard } from "./cai-calde-card";
import { CompaniiSimilare } from "./companii-similare";
import { ImbogatesteFirma } from "./imbogateste-firma";
import { CompanyTabs } from "./company-tabs";
import { IstoricEtape } from "./istoric-etape";
import { ContractSponsorizareSection } from "./contract-sponsorizare-section";
import { bifeDinEtapa } from "@/lib/etape-companie";
import { ferestreFiscale } from "@/lib/ferestre-fiscale";
import { segmentFirma } from "@/lib/id-scurt";
import { sumaEfectiva } from "@/lib/prioritizare-firme";
import { mecanismDinMarcaje, propozitieSezon, scriptApel } from "@/lib/script-apel";
import { urlsSemnate } from "@/lib/fisiere-private";
import { stadiuD177Valid } from "@/lib/stadii-d177";
import type { PersoanaDeAprobat } from "../actions";
import { DocumenteFirma } from "../../instrumente/_comun/documente-firma";
import { PaginiSociale } from "./pagini-sociale";
import { PipelineCard } from "./pipeline-card";
import { citesteMarcaje } from "@/lib/companii-marcaje";
import { MarcajeContact } from "../marcaje-contact";
import { listeazaSarcini } from "../../taskuri/actions";
import { ListaSarcini } from "../../taskuri/lista-sarcini";
import { ProgrameazaButton } from "../../taskuri/programeaza";
import { CalendarFirma } from "../../taskuri/calendar-firma";
import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";
import { aziBucuresti } from "@/lib/granturi/stari";
import { ScorCard } from "./scor-card";
import { ScriptTelefon } from "./script-telefon";
import { CampuriPersonalizateCard } from "../../components/campuri-personalizate-card";
import { valoriDinJson } from "@/lib/campuri-personalizate";
import { TagPills } from "./tag-pills";

// „Caută pe internet (AI)” rulează o căutare web de câteva zeci de secunde, din acțiunea apelată de pe această pagină.
export const maxDuration = 180;

const CONTRACT_TONE: Record<string, StatusTone> = { trimis: "blue", asteptare: "amber", semnat: "green", anulat: "red" };

const TABURI_VALIDE = ["prezentare", "contacte", "financiar", "sponsorizari", "contract", "notite", "activitate", "documente", "editare"];

export default async function CompanieProfilPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { orgSlug, id } = await params;
  const { tab } = await searchParams;
  const data = await getCompanieDetaliu(orgSlug, id);
  if (!data) notFound();
  const sarciniFirma = await listeazaSarcini(orgSlug, { companyId: data.companie.id });
  // adresa veche (UUID complet, doar hex) → adresa cu denumirea firmei
  if (id !== data.segmentCanonic) redirect(`/${orgSlug}/crm/companii/${data.segmentCanonic}`);
  const locale = await getLocale();
  const dict = COMPANII_DICT[locale].detail;
  const ui = COMPANII_UI_DICT[locale].fisa;
  const nf = intlLocale(locale);
  // „Căi calde” sunt incluse din pachetul IMPACT: fără el, în locul cardului apare o notă despre pachet.
  const access = await requireOrgAccess(orgSlug);
  const areCaiCalde = areModul(pachetPentruModule(access.orgPackage, access.userEmail), "cai-calde");
  const cai = areCaiCalde ? await getCaiCalde(orgSlug, data.companie.id) : null;
  const arePrioritizare = areModul(pachetPentruModule(access.orgPackage, access.userEmail), "prioritizare-firme");
  const similare = arePrioritizare && data.companie.caen ? await getCompaniiSimilare(orgSlug, data.companie.id, data.companie.caen).catch(() => []) : [];
  const areProspectare = areModul(pachetPentruModule(access.orgPackage, access.userEmail), "prospectare-multi");
  const prospectare = areProspectare ? await getStareProspectare(orgSlug, data.companie.id) : null;
  const areAi = areModul(pachetPentruModule(access.orgPackage, access.userEmail), "ai-agenti");

  const { companie: c, sponsorizari, notite, contacte, responsabili, jurnalEtape, orgNume, userEmail, campanii, campuriDefs } = data;
  // Suma cu care se lucrează: cea introdusă de mână, altfel estimarea din bilanț (nu se scrie în baza de date).
  const sumaCuEstimare = sumaEfectiva(c.sumaDisponibila, { regimFiscal: c.regimFiscal, profit: c.profit, ca: c.ca, impozit: c.impozit });
  const areCampuri = areModul(pachetPentruModule(access.orgPackage, access.userEmail), "campuri-personalizate");
  const extra = (c.extra ?? {}) as {
    etapeBifate?: string[];
    deAprobat?: PersoanaDeAprobat[];
    d177Stadiu?: string;
    documente?: { id: string; nume: string; ref: string; tip: string; marime: number; la: string; deNume: string | null }[];
  };
  // Documentele stau în bucket privat — URL semnat, cu valabilitate scurtă, generat la fiecare afișare.
  const documenteSemnate = await urlsSemnate((extra.documente ?? []).map((d) => ({ ...d, fisierUrl: d.ref })));
  const documente = documenteSemnate.map((d) => ({ id: d.id, nume: d.nume, tip: d.tip, marime: d.marime, la: d.la, deNume: d.deNume, url: d.fisierUrl }));
  // Firmele care încă n-au sponsorizat se deschid direct pe „Contacte”; ?tab=… alege explicit tabul.
  const tabCerut = Array.isArray(tab) ? tab[0] : tab;
  const nuAreSponsorizat = sponsorizari.length === 0 && !(c.sumaSponsorizata && c.sumaSponsorizata > 0) && c.status !== "won";
  const defaultTab = tabCerut && TABURI_VALIDE.includes(tabCerut) ? tabCerut : nuAreSponsorizat ? "contacte" : "prezentare";

  const activitate = [
    ...sponsorizari.map((s) => ({
      la: new Date(`${s.data}T12:00:00Z`),
      text: dict.activitateText.sponsorizare(s.suma.toLocaleString(nf), s.proiect),
    })),
    ...notite.map((n) => ({ la: n.createdAt, text: dict.activitateText.notita(n.text.length > 80 ? n.text.slice(0, 80) + "…" : n.text) })),
    ...contacte.map((ct) => ({ la: ct.createdAt, text: dict.activitateText.contactAdaugat(ct.nume) })),
  ]
    .sort((a, b) => b.la.getTime() - a.la.getTime())
    .map((a) => ({ la: a.la.toISOString(), text: a.text }));

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <Breadcrumb items={[{ label: dict.breadcrumbCompanii, href: `/${orgSlug}/crm/companii` }, { label: c.nume }]} />

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-[var(--ci-radius-btn)] bg-[var(--ci-primary-soft)] text-[var(--ci-primary)]">
              <Building2 className="h-6 w-6" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="ci-display text-lg font-bold text-[var(--ci-text)]">{c.nume}</h1>
                <MarcajeContact companyId={c.id} initial={{ sunat: !!citesteMarcaje(c.extra).sunat, refuz: !!citesteMarcaje(c.extra).refuz, faraDecident: !!citesteMarcaje(c.extra).faraDecident }} />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge tone={c.status === "won" ? "green" : c.status === "lost" ? "red" : c.status === "parked" ? "neutral" : "blue"}>{c.status}</Badge>
                {c.industrie && <Badge tone="neutral">{c.industrie}</Badge>}
                {c.contractStatus && <Badge tone={CONTRACT_TONE[c.contractStatus]} icon={false}>{dict.contractPrefix} {dict.contractLabel[c.contractStatus as keyof typeof dict.contractLabel]}</Badge>}
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--ci-text-muted)]">
                {[c.localitate, c.judet].filter(Boolean).join(", ")}
                {c.site && ` · ${c.site}`}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--ci-text-muted)]">
                {c.cui && <span className="ci-tabular font-medium text-[var(--ci-text)]">{c.cui}</span>}
                {c.caen && <span>{dict.caen} {c.caen}</span>}
                {c.nrAngajati != null && <span>· {dict.angajati(c.nrAngajati)}</span>}
                {c.numarContract && (
                  <span className="ci-tabular">· {dict.contractNr(c.numarContract, c.dataSemnare ? formatData(c.dataSemnare) : "")}</span>
                )}
              </div>
            </div>
          </div>
          <nav aria-label={ui.documenteAria} className="flex flex-wrap items-center gap-2">
            {[
              { href: `/${orgSlug}/crm/instrumente/raport-companii/impact?firma=${c.id}`, eticheta: ui.raportImpact, Icon: FileText },
              { href: `/${orgSlug}/crm/instrumente/scrisori/generator?firma=${c.id}`, eticheta: ui.scrisoare, Icon: Mail },
              { href: `/${orgSlug}/crm/instrumente/certificate/generator?firma=${c.id}`, eticheta: ui.certificat, Icon: Award },
            ].map(({ href, eticheta, Icon }) => (
              <Link key={eticheta} href={href} prefetch={false} className="inline-flex items-center gap-1.5 rounded-[var(--ci-radius-btn)] border border-[var(--ci-border)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--ci-text)] hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {eticheta}
              </Link>
            ))}
          </nav>
        </div>

        <PaginiSociale companyId={c.id} nume={c.nume} linkedin={c.linkedin} facebook={c.facebook} />

        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--ci-border)] pt-4 sm:grid-cols-4">
          <Stat label={dict.stats.totalSponsorizat} value={`${(c.sumaSponsorizata ?? 0).toLocaleString(nf)} RON`} />
          <Stat label={dict.stats.soldDisponibil} value={sumaCuEstimare.estimata ? `~${sumaCuEstimare.suma.toLocaleString(nf)} RON ${ui.estimat}` : c.sumaDisponibila != null ? `${c.sumaDisponibila.toLocaleString(nf)} RON` : "—"} />
          <Stat label={dict.stats.sponsorizari} value={String(sponsorizari.length)} />
          <Stat label={dict.stats.ultimaActivitate} value={activitate[0] ? formatDataRelativa(activitate[0].la) : "—"} />
        </div>
      </Card>

      <DocumenteFirma orgSlug={orgSlug} firmaId={c.id} />

      <ScorCard
        base={`/${orgSlug}/crm`}
        locale={locale}
        input={{
          sumaDisponibila: sumaCuEstimare.suma > 0 || c.sumaDisponibila != null ? sumaCuEstimare.suma || c.sumaDisponibila : null, sumaEstimata: sumaCuEstimare.estimata,
          cald: (cai?.length ?? 0) > 0, ca: c.ca, profit: c.profit, nrAngajati: c.nrAngajati,
          recurent: c.recurent, temperatura: c.temperatura, sumaSponsorizata: c.sumaSponsorizata, stage: c.stage,
          contacte: contacte.map((ct) => ({ dept: ct.dept, cheie: ct.cheie })),
        }}
      />

      {arePrioritizare && (
        <ScriptTelefon
          script={scriptApel({
            firma: c.nume,
            ong: orgNume,
            askLei: sumaCuEstimare.suma,
            mecanism: mecanismDinMarcaje(c.d177, c.mec20),
            sezon: propozitieSezon(ferestreFiscale(new Date())),
            persoana: ((contacte.find((ct) => ct.cheie) ?? contacte[0])?.nume ?? "").trim().split(/\s+/)[0] || null,
          })}
        />
      )}

      {cai ? (
        <CaiCaldeCard orgSlug={orgSlug} cai={cai} locale={locale} />
      ) : (
        <ModulBlocatInline
          orgSlug={orgSlug}
          modul="cai-calde"
          descriere={ui.descriereCaiCalde}
          poateSchimba={access.role === "owner" || access.role === "admin"}
        />
      )}

      {similare.length > 0 && c.caen && <CompaniiSimilare caen={c.caen} judet={c.judet} lista={similare.map((r) => ({ ...r, href: `/${orgSlug}/crm/companii/${segmentFirma(r.nume, r.id)}` }))} />}

      {prospectare?.furnizoriConfigurati.includes("apollo") && (!(c.industrie ?? "").trim() || c.nrAngajati == null) && <ImbogatesteFirma orgSlug={orgSlug} companyId={c.id} />}

      {prospectare ? (
        <DecidentiCard orgSlug={orgSlug} companyId={c.id} stare={prospectare} aiDisponibil={areAi} />
      ) : (
        <ModulBlocatInline
          orgSlug={orgSlug}
          modul="prospectare-multi"
          descriere={ui.descriereProspectare}
          poateSchimba={access.role === "owner" || access.role === "admin"}
        />
      )}

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ci-border)] px-4 py-3">
          <h2 className="ci-display text-[14px] font-semibold text-[var(--ci-text)]">{SARCINI_DICT[locale].sectiune}</h2>
          <ProgrameazaButton varianta="secundar" firma={{ id: c.id, nume: c.nume }} />
        </div>
        <div className="grid md:grid-cols-[300px_1fr]">
          <div className="border-b border-[var(--ci-border)] md:border-r md:border-b-0">
            <CalendarFirma firma={{ id: c.id, nume: c.nume }} azi={aziBucuresti()} zileCuSarcini={sarciniFirma.map((s) => s.scadenta)} />
          </div>
          <div className="min-w-0">
            {sarciniFirma.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-[var(--ci-text-muted)]">{SARCINI_DICT[locale].nicioSarcinaFirma}</p>
            ) : (
              <ListaSarcini sarcini={sarciniFirma} azi={aziBucuresti()} faraFirma />
            )}
          </div>
        </div>
      </Card>

      <PipelineCard
        companyId={c.id}
        bifate={extra.etapeBifate ?? bifeDinEtapa(c.stage === "sponsorizat" ? "contract_semnat" : c.stage)}
        status={c.status}
      />

      <IstoricEtape intrari={jurnalEtape} locale={locale} />

      <TagPills
        companyId={c.id}
        initial={{ temperatura: c.temperatura, recurent: c.recurent, d177: c.d177, mec20: c.mec20, decembrie: c.decembrie }}
        responsabili={responsabili}
        ownerIdInitial={c.ownerId}
      />

      {areCampuri && <CampuriPersonalizateCard entitate="companie" idEntitate={c.id} defs={campuriDefs} valori={valoriDinJson(c.campuri)} />}

      <CompanyTabs
        firma={{
          id: c.id, nume: c.nume, status: c.status, industrie: c.industrie, contractStatus: c.contractStatus,
          cui: c.cui, nrRegCom: c.nrRegCom, judet: c.judet, localitate: c.localitate, adresa: c.adresa,
          caen: c.caen, anInfiintare: c.anInfiintare, site: c.site, linkedin: c.linkedin, facebook: c.facebook,
          administrator: c.administrator, ca: c.ca, profit: c.profit, impozit: c.impozit, regimFiscal: c.regimFiscal,
          anBilant: c.anBilant, nrAngajati: c.nrAngajati, sumaDisponibila: c.sumaDisponibila, sumaPropusa: c.sumaPropusa,
          sumaSponsorizata: c.sumaSponsorizata, numarContract: c.numarContract, dataSemnare: c.dataSemnare, nota: c.nota,
          anafActiv: c.anafActiv, anafVerificatLa: c.anafVerificatLa ? c.anafVerificatLa.toISOString() : null,
        }}
        sponsorizari={sponsorizari}
        notite={notite}
        contacte={contacte}
        activitate={activitate}
        campanii={campanii}
        documente={documente}
        d177Stadiu={stadiuD177Valid(extra.d177Stadiu) ? extra.d177Stadiu : "nou"}
        defaultTab={defaultTab}
        ghid={{
          firma: { id: c.id, nume: c.nume, administrator: c.administrator, linkedin: c.linkedin, site: c.site },
          deAprobat: extra.deAprobat ?? [],
          orgNume,
          emailContact: userEmail,
        }}
        contractSectiune={
          <ContractSponsorizareSection
                firma={{
                  nume: c.nume, cui: c.cui, nrRegCom: c.nrRegCom, judet: c.judet, localitate: c.localitate, adresa: c.adresa,
                  administrator: c.administrator, sumaPropusa: c.sumaPropusa, numarContract: c.numarContract, dataSemnare: c.dataSemnare,
                  emailSemnatar: (contacte.find((ct) => ct.cheie && ct.email) ?? contacte.find((ct) => ct.email))?.email ?? null,
                  responsabil: responsabili.find((r) => r.id === c.ownerId)?.name ?? null,
                  mec20: c.mec20,
                  recurent: c.recurent,
                }}
              />
        }
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[12px] text-[var(--ci-text-muted)]">{label}</p>
      <p className="ci-tabular mt-0.5 truncate text-[15px] font-semibold text-[var(--ci-text)]">{value}</p>
    </div>
  );
}
