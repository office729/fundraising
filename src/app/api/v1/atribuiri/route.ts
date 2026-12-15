import { sql } from "drizzle-orm";

import { FEREASTRA_ATRIBUIRI_ZILE, parametriAtribuiri, randAtribuiri } from "@/lib/api-publica";
import { raspuns, raspunsEroare, ruta } from "@/lib/api-publica-rute";
import { inOrgApi } from "@/lib/api-publica-server";

const MAX_RANDURI = 2000;

// GET /api/v1/atribuiri?utm_source=…&de_la=2026-01-01 — totalurile donațiilor încasate atribuite unei surse, pe campanie (utm_campaign) și cod (utm_content).
// Atribuirea e cea din raportul de reclame (ultimul clic cu UTM înainte de donație, cel mult 30 de zile). Suma e în lei, după rambursări.
// Reînnoirile lunare ale unui abonament pornit dintr-o donație atribuită se numără separat. Fără donatori, e-mailuri sau donații individuale. Permisiune: atribuiri:citire.
export const GET = ruta("atribuiri:citire", async (req, cheie) => {
  const u = new URL(req.url);
  const v = parametriAtribuiri(u.searchParams.get("utm_source"), u.searchParams.get("de_la"));
  if (!v.ok) return raspunsEroare(400, v.cod, v.mesaj);
  const { sursa, deLa } = v.p;
  const randuri = (await inOrgApi(cheie.orgId, (tx) =>
    tx.execute(sql`
      with atrib as (
        select a.utm_campaign as campanie, a.utm_content as cod, d.id, d.created_at, d.recurenta, d.stripe_subscription_id as abonament,
          greatest(d.suma - d.suma_rambursata, 0) as lei
        from donatie_atribuiri a
        join fundraising_donations d on d.id = a.donatie_id and d.org_id = a.org_id
        where a.org_id = ${cheie.orgId} and d.org_id = ${cheie.orgId} and a.utm_source = ${sursa} and d.status = 'reusita'
          and (a.click_la is null or d.created_at - a.click_la <= make_interval(days => ${FEREASTRA_ATRIBUIRI_ZILE}::int))
          and (${deLa ? deLa.toISOString() : null}::timestamptz is null or d.created_at >= ${deLa ? deLa.toISOString() : null}::timestamptz)
      ),
      reinnoiri as (
        select a.campanie, a.cod, count(x.id) as n, sum(greatest(x.suma - x.suma_rambursata, 0)) as lei
        from atrib a
        join fundraising_donations x on x.org_id = ${cheie.orgId} and x.stripe_subscription_id = a.abonament and x.id <> a.id and x.status = 'reusita'
        where a.abonament is not null and not exists (select 1 from donatie_atribuiri y where y.donatie_id = x.id)
        group by a.campanie, a.cod
      )
      select a.campanie, a.cod, count(*) as donatii, sum(a.lei) as suma_lei, count(*) filter (where a.recurenta) as recurente,
        min(a.created_at) as prima_la, max(a.created_at) as ultima_la, coalesce(max(r.n), 0) as reinnoiri, coalesce(max(r.lei), 0) as suma_reinnoiri_lei
      from atrib a left join reinnoiri r on r.campanie is not distinct from a.campanie and r.cod is not distinct from a.cod
      group by a.campanie, a.cod
      order by a.campanie nulls last, a.cod nulls last
      limit ${MAX_RANDURI}`),
  )) as unknown as Record<string, unknown>[];
  return raspuns({ data: randuri.map(randAtribuiri), sursa, de_la: deLa ? deLa.toISOString().slice(0, 10) : null, model: `ultimul clic, ${FEREASTRA_ATRIBUIRI_ZILE} de zile`, moneda: "RON" });
});
