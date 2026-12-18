import Link from "next/link";

import { requireOrgAccess } from "@/lib/auth/guard";
import { aziBucuresti } from "@/lib/granturi/stari";
import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";
import { getLocale } from "@/lib/i18n/get-locale";

import { Card } from "../components/ui/card";
import { EmptyState } from "../components/ui/states";
import { listeazaSarcini } from "./actions";
import { ListaSarcini } from "./lista-sarcini";
import { ProgrameazaButton } from "./programeaza";

export const dynamic = "force-dynamic";

const VEDERI = ["toate", "intarziate", "azi", "programate", "facute"] as const;

// Task-uri și follow-up: tot ce e de făcut, cu filtre pe termen și „doar ale mele”.
export default async function TaskuriPage({ params, searchParams }: { params: Promise<{ orgSlug: string }>; searchParams: Promise<{ v?: string; mele?: string }> }) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  await requireOrgAccess(orgSlug);
  const vedere = VEDERI.find((v) => v === sp.v) ?? "toate";
  const doarMele = sp.mele === "1";
  const [sarcini, locale] = await Promise.all([listeazaSarcini(orgSlug, { vedere, doarMele }), getLocale()]);
  const d = SARCINI_DICT[locale];
  const adresa = (v: string, mele: boolean) => `/${orgSlug}/crm/taskuri?v=${v}${mele ? "&mele=1" : ""}`;
  const pastila = (activ: boolean) =>
    `rounded-full border px-3 py-1.5 text-[12px] font-semibold ${activ ? "border-[var(--ci-primary)] bg-[var(--ci-primary-soft)] text-[var(--ci-primary)]" : "border-[var(--ci-border)] text-[var(--ci-text-muted)] hover:bg-[var(--ci-surface-2)]"}`;

  return (
    <div className="mx-auto max-w-[1000px] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="ci-display text-lg font-bold text-[var(--ci-text)]">{d.titlu}</h1>
          <p className="mt-0.5 text-[13px] text-[var(--ci-text-muted)]">{d.descriere}</p>
        </div>
        <ProgrameazaButton />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {VEDERI.map((v) => (
          <Link key={v} href={adresa(v, doarMele)} aria-current={vedere === v ? "page" : undefined} className={pastila(vedere === v)}>
            {d.filtre[v]}
          </Link>
        ))}
        <Link href={adresa(vedere, !doarMele)} aria-pressed={doarMele} className={`${pastila(doarMele)} ml-auto`}>
          {d.doarAleMele}
        </Link>
      </div>

      <Card padded={false}>
        {sarcini.length === 0 ? (
          <div className="p-5">
            <EmptyState title={d.gol} description={d.golAjutor} />
          </div>
        ) : (
          <ListaSarcini sarcini={sarcini} azi={aziBucuresti()} />
        )}
      </Card>
    </div>
  );
}
