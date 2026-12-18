/* `drizzle-kit push` DROPUIE toate politicile RLS create manual (CASCADE),
 * la FIECARE rulare — nu doar când schema se schimbă (drizzle-kit nu le
 * urmărește ca parte din schemă). Rulează acest script imediat după orice
 * `npm run db:push`, altfel aplicația rămâne blocată (FORCE ROW LEVEL
 * SECURITY + zero politici = deny-all pe toate tabelele).
 *
 * ⚠️ Toate expresiile de mai jos folosesc `nullif(current_setting(...), '')`
 * în loc de `current_setting(...)` simplu, înainte de orice `::uuid` sau
 * `is not null`. Motiv confirmat direct: prin Supavisor (pooler-ul folosit
 * pentru IPv4, vezi MIGRATOR_DATABASE_URL/DATABASE_URL), un GUC custom
 * nesetat întoarce STRING GOL (''), NU NULL ca pe o conexiune directă.
 * Fără `nullif`: `''::uuid` aruncă eroare (nu doar „0 rânduri"), iar
 * `'' is not null` e ADEVĂRAT — politica `organizations_insert_authenticated`
 * ar fi fost permisivă mereu, indiferent dacă user_id chiar era setat.
 *
 * Sursa politicilor: documentation/rls-setup.sql (secțiunile 3-4). Dacă
 * adaugi un tabel nou de tenant, adaugă politica lui și AICI, în ordine.
 *
 * ⚠️ Politicile `*_webhook_*` (fundraising_pages/fundraising_donations/
 * donatori_reali) sunt gated DOAR de GUC-ul global `app.public_lookup`,
 * fără nicio restricție suplimentară pe rândul vizat — cât timp acel GUC e
 * `true` pe tranzacția curentă, politica deschide operația respectivă pe TOT
 * tabelul, nu doar pe rândul pe care-l țintește codul. Scoparea reală vine
 * DOAR din faptul că fiecare query care rulează într-o asemenea tranzacție
 * are propriul `.where()`/`.set()` precis. Orice query NOU adăugat într-o
 * tranzacție cu `app.public_lookup = 'true'` (webhook Stripe, sau lookup-ul
 * de organizație din creeaza/doneaza actions) TREBUIE să aibă propriul
 * predicat explicit de id/org_id — RLS nu-l oferă aici.
 *
 * Folosește MIGRATOR_DATABASE_URL din .env.local — rulează cu:
 *   node --env-file=.env.local scripts/restore-rls.mjs
 */
import postgres from "postgres";

const url = process.env.MIGRATOR_DATABASE_URL;
if (!url) {
  console.error("MIGRATOR_DATABASE_URL lipsește din mediu.");
  process.exit(1);
}

const sql = postgres(url, { connect_timeout: 8 });

const POLICIES = [
  `create policy app_users_visible on app_users for select using (
    email = current_setting('app.current_user_email', true)
    or id = nullif(current_setting('app.current_user_id', true), '')::uuid
    or id in (
      select m2.user_id from memberships m1
      join memberships m2 on m2.org_id = m1.org_id
      where m1.user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
    )
  )`,
  `create policy app_users_insert_self on app_users for insert with check (true)`,
  // LIPSEA — acceptBeneficiaryInviteAction actualizează account_type pe
  // propriul rând (după ce ensureAppUser a stabilit deja app.current_user_id),
  // dar fără nicio politică UPDATE care să se aplice, update-ul rula
  // silențios pe 0 rânduri — account_type rămânea mereu NULL, la fel cum
  // era cazul fundraising_pages mai jos înainte de fix.
  `create policy app_users_self_update on app_users for update using (
    id = nullif(current_setting('app.current_user_id', true), '')::uuid
  )`,
  // LIPSEA — niciun context de încredere (cron-ul de reînnoire Netopia,
  // factureazaPlata, panoul platform-admin) nu putea citi emailul owner-ului
  // unei organizații — app_users nu avea NICIO politică gated pe
  // app.public_lookup (doar organizations_public_lookup mai jos), deci
  // JOIN-ul memberships+app_users rula silențios pe 0 rânduri. Găsit abia
  // când reînnoirea automată chiar a avut un token de testat (cron-ul
  // întorcea mereu 0 organizații procesate, deși toate condițiile SQL erau
  // îndeplinite).
  `create policy app_users_public_lookup on app_users for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy memberships_self on memberships for select using (user_id = nullif(current_setting('app.current_user_id', true), '')::uuid)`,
  `create policy memberships_insert_self on memberships for insert with check (user_id = nullif(current_setting('app.current_user_id', true), '')::uuid)`,
  // Vezi app_users_public_lookup mai sus — aceeași cauză (cron reînnoire +
  // panoul platform-admin).
  `create policy memberships_public_lookup on memberships for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy organizations_member on organizations for select using (
    id in (select org_id from memberships where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid)
  )`,
  `create policy organizations_insert_authenticated on organizations for insert with check (nullif(current_setting('app.current_user_id', true), '') is not null)`,
  `create policy organizations_update_admin on organizations for update using (
    id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  // Lookup public de organizație DUPĂ SLUG — folosit de orice rută publică
  // ce trebuie să rezolve org_id înainte de un INSERT (Formularul 230,
  // paginile de strângere fonduri) sau de webhook-ul Stripe (actualizări de
  // stare, tot server-side/trusted). Slug-ul e oricum public (apare în orice
  // URL din CRM) — nu e o scurgere de date noi; codul care folosește politica
  // asta selectează DOAR coloana `id`.
  `create policy organizations_public_lookup on organizations for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // LIPSEA — webhook-ul Stripe (activare abonament: subscription_status,
  // stripe_customer_id, stripe_subscription_id, current_period_end) rula pe
  // `db` global (fără context de owner/admin), deci organizations_update_admin
  // de mai sus nu se aplica — update-ul rula silențios pe 0 rânduri, la fel ca
  // account_type mai sus. Gated de același app.public_lookup.
  `create policy organizations_webhook_update on organizations for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // platform_payments — plățile abonamentului platformei (Netopia). Membrii
  // organizației își pot CREA comenzi (INSERT) și le pot CITI (pagina de rezultat),
  // dar NU le pot modifica: statusul ("reusita" etc.) îl fixează doar IPN-ul
  // verificat al Netopia (api/netopia/ipn), în contextul de încredere
  // app.public_lookup — altfel un membru și-ar putea marca singur plata reușită.
  `create policy platform_payments_tenant_isolation on platform_payments for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy platform_payments_member_insert on platform_payments for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid and status = 'in_asteptare'
  )`,
  // INSERT din cron-ul de reînnoire automată (api/cron/netopia-reinnoire) —
  // rulează FĂRĂ o sesiune de organizație (fără app.current_org_id), doar cu
  // app.public_lookup, la fel ca celelalte webhook-uri/cron-uri.
  `create policy platform_payments_webhook_insert on platform_payments for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy platform_payments_webhook_select on platform_payments for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy platform_payments_webhook_update on platform_payments for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy companies_tenant_isolation on companies
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy contacts_tenant_isolation on contacts
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy crm_kv_tenant_isolation on crm_kv
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // certificate_verificari: certificatele emise de organizație (izolare pe org) + citirea publică a unui certificat după cod.
  // ⚠️ Politica publică deschide SELECT pe tot tabelul cât timp GUC-ul e activ: interogarea paginii /v/<cod> are mereu `where cod = …`
  // și selectează doar coloanele afișate pe certificat.
  `create policy certificate_verificari_tenant_isolation on certificate_verificari
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy certificate_verificari_public_lookup on certificate_verificari for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // company_sponsorizari / company_notite — modulul CRM Companii (Calm Impact),
  // orgId denormalizat direct pe rând (ca la contacts) — izolare simplă.
  `create policy company_sponsorizari_tenant_isolation on company_sponsorizari
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy company_notite_tenant_isolation on company_notite
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy company_stage_log_tenant_isolation on company_stage_log
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // apeluri: membrii organizației văd doar apelurile proprii (SELECT normal).
  // Scrierea (creare la inițiere, actualizare status/durată la finalizare) o
  // fac DOAR webhook-urile Twilio (context server, de încredere — validare
  // prin semnătura Twilio în cod, nu prin sesiune de utilizator), la fel ca
  // webhook-ul Stripe — gated de același GUC app.public_lookup.
  `create policy apeluri_tenant_isolation on apeluri for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy apeluri_webhook_insert on apeluri for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy apeluri_webhook_update on apeluri for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Callback-ul Twilio de final de apel (api/twilio/voice-status) face UPDATE ...
  // WHERE id = ... sub public_lookup. Un UPDATE cu WHERE citește rândurile, deci are
  // nevoie și de SELECT — fără el rula pe 0 rânduri și apelurile rămâneau "sunând".
  `create policy apeluri_public_lookup_select on apeluri for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // invites: vizibile fie de admin/owner-ul organizației (listă), fie de
  // cine deține token-ul din link (acceptare) — vezi app.invite_lookup_token
  // în src/app/invite/[token]/actions.ts.
  `create policy invites_org_admin_select on invites for select using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy invites_token_select on invites for select using (
    token = nullif(current_setting('app.invite_lookup_token', true), '')
  )`,
  `create policy invites_org_admin_insert on invites for insert with check (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy invites_token_update on invites for update using (
    token = nullif(current_setting('app.invite_lookup_token', true), '')
  )`,
  // formular230_submissions: SELECT doar pentru membrii organizației (statistica
  // din CRM); INSERT public — cine completează link-ul distribuit nu e
  // autentificat și nu poate trece de politica de mai sus, deci trebuie o
  // politică separată, FOR INSERT. org_id vine din server (rezolvat prin
  // organizations_public_lookup mai sus, NU dintr-o valoare trimisă de client),
  // deci `with check (true)` e sigur aici — la fel ca `app_users_insert_self`.
  `create policy formular230_tenant_isolation on formular230_submissions for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy formular230_public_insert on formular230_submissions for insert with check (true)`,
  // Ștergerea (ex. un răspuns dublu/test) e permisă oricărui membru — la fel
  // ca SELECT-ul de mai sus, nu doar admin/owner — pentru că acțiunea din
  // cod (stergeFormular230) foloseşte withOrgSession, nu withOrgAdmin.
  `create policy formular230_member_delete on formular230_submissions for delete using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,

  // formular230_beneficiari: SELECT pentru orice membru (la fel ca răspunsurile
  // în sine); scris (adăugare/editare/ștergere cont, upload șablon PDF) doar
  // admin/owner — sunt datele bancare ale organizației. Lookup public separat,
  // pentru formularul public + POST-ul de trimitere, care rezolvă beneficiarul
  // din slug fără sesiune (app.public_lookup, ca la organizations).
  `create policy formular230_beneficiari_tenant_isolation on formular230_beneficiari for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy formular230_beneficiari_admin_insert on formular230_beneficiari for insert with check (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy formular230_beneficiari_admin_update on formular230_beneficiari for update using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy formular230_beneficiari_admin_delete on formular230_beneficiari for delete using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy formular230_beneficiari_public_lookup on formular230_beneficiari for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,

  // formular230_campanii_email: evidența trimiterilor campaniei de reamintire
  // (cel mult una per organizație per an — unique(org_id, an), verificat de
  // cron ÎNAINTE să trimită, ca să nu dubleze). SELECT pentru orice membru
  // (statusul „trimis pe X" din panou); INSERT admin/owner (trimitere manuală)
  // SAU contextul de încredere al cron-ului (app.public_lookup, ca la
  // webhook-urile Stripe/Twilio — cron-ul nu are sesiune de user).
  `create policy formular230_campanii_email_tenant_isolation on formular230_campanii_email for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy formular230_campanii_email_admin_insert on formular230_campanii_email for insert with check (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy formular230_campanii_email_cron_insert on formular230_campanii_email for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Fără SELECT sub public_lookup, verificarea cron-ului „s-a trimis deja anul
  // ăsta?" întorcea mereu 0 rânduri (RLS ascunde totul) — ar fi retrimis zilnic.
  `create policy formular230_campanii_email_public_lookup_select on formular230_campanii_email for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Campanie rezumabilă: revendicare/actualizare/retragere în contextul de
  // încredere + jurnalul per destinatar (lib/formular230-campanie.ts).
  // Lifecycle (2026-10-02): vezi documentation/rls-setup.sql.
  `create policy memberships_org_select on memberships for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy memberships_org_delete on memberships for delete using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
    and role <> 'owner'
  )`,
  `create policy invites_org_admin_delete on invites for delete using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy organizations_owner_delete on organizations for delete using (
    id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role = 'owner'
    )
  )`,
  `create policy formular230_campanii_email_public_lookup_update on formular230_campanii_email for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy formular230_campanii_email_public_lookup_delete on formular230_campanii_email for delete using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy donatori_reali_member_delete on donatori_reali for delete using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // --- adăugate la audit (6 oct 2026): existau pe baza live, dar lipseau din script (un db:push + restore le pierdea) ---
  `create policy fundraising_donations_member_delete_neterminate on fundraising_donations for delete using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
    and status in ('in_asteptare', 'esuata')
  )`,
  `create policy auth_rate_limits_all on auth_rate_limits for all using (true) with check (true)`,
  `create policy formular230_member_update on formular230_submissions for update using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Registrul persistent al organizațiilor create (anti-resetare a probei) și arhiva plăților abonamentului.
  `create policy org_creari_registru_insert on org_creari_registru for insert with check (true)`,
  `create policy org_creari_registru_select on org_creari_registru for select using (true)`,
  `create policy platform_payments_arhiva_insert on platform_payments_arhiva for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy email_suppression_tenant_select on email_suppression for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy email_suppression_tenant_insert on email_suppression for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy email_suppression_public_lookup_select on email_suppression for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy email_suppression_public_lookup_insert on email_suppression for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy formular230_destinatari_tenant_isolation on formular230_destinatari for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy formular230_destinatari_member_delete on formular230_destinatari for delete using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy formular230_destinatari_public_lookup_select on formular230_destinatari for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy formular230_destinatari_public_lookup_insert on formular230_destinatari for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,

  // fundraising_pages: conținutul paginii (titlu/poveste/țintă/suma strânsă)
  // e vizibil public INDIFERENT de status — nu e date sensibile, iar o
  // campanie închisă trebuie să rămână arhivată/vizibilă (pagina publică
  // afișează un banner "închisă" în loc de formular, nu dispare). Gating-ul
  // real e în cod: doneazaAction respinge donații pe o pagină status !=
  // 'activa'. Membrii organizației văd TOATE paginile lor prin a doua
  // politică. Creare = publică (susținătorul nu e autentificat); actualizarea
  // sumei strânse o face DOAR webhook-ul Stripe.
  `create policy fundraising_pages_public_select on fundraising_pages for select using (true)`,
  `create policy fundraising_pages_tenant_isolation on fundraising_pages for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Restrâns la statusul inițial așteptat (niciun cod nu inserează vreodată
  // altă valoare) — RLS impune invariantul la nivel de bază de date, nu doar
  // prin convenția "codul nu trimite niciodată alt status".
  `create policy fundraising_pages_public_insert on fundraising_pages for insert with check (status = 'activa')`,
  `create policy fundraising_pages_webhook_update on fundraising_pages for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // LIPSEA — editeazaPaginaAdminAction/comutaStatusPaginaStrangereFonduri/
  // actualizeazaImaginePaginaAction (CRM, sesiune de membru) actualizau
  // fundraising_pages fără nicio politică UPDATE care să se aplice în acel
  // context (doar cea de mai sus, gated pe webhook) — updateurile lor
  // rulau silențios pe 0 rânduri. Necesară și pentru creditarea unei
  // donații offline (adaugaDonatieOfflineAction), care incrementează
  // suma_stransa din același context de membru.
  `create policy fundraising_pages_member_update on fundraising_pages for update using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy fundraising_pages_admin_delete on fundraising_pages for delete using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  // fundraising_donations: nu au o politică publică de SELECT — un vizitator
  // nu are niciun motiv legitim să citească donații individuale (nume/email/
  // sumă), doar să insereze una nouă (înainte de a fi trimis spre Stripe) și
  // apoi webhook-ul s-o confirme. CRM-ul organizației le vede pe toate.
  `create policy fundraising_donations_tenant_isolation on fundraising_donations for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Donații confirmate ("reusita") — vizibile public pe pagina campaniei
  // (donații recente + top donatori). Codul care citește prin politica asta
  // NU selectează niciodată email_donator — controlul e la nivel de coloană
  // în interogare, nu doar la nivel de rând (RLS nu ascunde coloane).
  `create policy fundraising_donations_public_select on fundraising_donations for select using (
    status = 'reusita'
  )`,
  // Restrâns la statusul inițial așteptat — doneazaAction nu inserează
  // niciodată altă valoare. Reînnoirile lunare (invoice.paid) NU trec prin
  // această politică — ele inserează direct status='reusita', printr-o
  // politică separată, gated de contextul de încredere al webhook-ului.
  `create policy fundraising_donations_public_insert on fundraising_donations for insert with check (
    status = 'in_asteptare'
  )`,
  `create policy fundraising_donations_webhook_insert on fundraising_donations for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy fundraising_donations_webhook_select on fundraising_donations for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy fundraising_donations_webhook_update on fundraising_donations for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Donație offline/manuală (transfer bancar, cash, sau test înainte de
  // Stripe live) — înregistrată direct de un admin din CRM, cu status
  // 'reusita' imediat (nu există sesiune Checkout de confirmat async).
  `create policy fundraising_donations_member_insert on fundraising_donations for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Anonimizarea la cererea GDPR a unui donator (crm/donatori/reali/gdpr-actions.ts)
  // face UPDATE din contextul de membru — fără politică, rula silențios pe 0 rânduri.
  `create policy fundraising_donations_member_update on fundraising_donations for update using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,

  // donatori_reali: doar organizația își vede propriii donatori reali;
  // scris DOAR de webhook-ul Stripe (upsert după org_id+email).
  `create policy donatori_reali_tenant_isolation on donatori_reali for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy donatori_reali_webhook_insert on donatori_reali for insert with check (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  `create policy donatori_reali_webhook_update on donatori_reali for update using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // SELECT sub public_lookup: cron-ul de reamintiri, dezabonarea (rută publică)
  // și ON CONFLICT DO UPDATE / UPDATE ... WHERE din webhook-ul Stripe citesc
  // rândurile prin RLS — fără el vedeau 0 rânduri (sau eroare la upsert).
  `create policy donatori_reali_public_lookup_select on donatori_reali for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Aceeași creditare (crediteazaPaginaSiDonator) rulează și din contextul
  // de membru (donație offline înregistrată manual în CRM) — nu doar din
  // webhook-ul Stripe (public_lookup).
  `create policy donatori_reali_member_insert on donatori_reali for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy donatori_reali_member_update on donatori_reali for update using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,

  // donator_notite: notițe reale pe donatori reali (modulul Persoane fizice)
  // — la fel ca company_notite, orice membru al organizației poate
  // citi/scrie/șterge (nu doar admin/owner), fără context de webhook.
  `create policy donator_notite_tenant_isolation on donator_notite
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,

  // fundraising_updates: text public (nu e sensibil, e menit distribuirii),
  // scris DOAR de owner/admin din CRM.
  `create policy fundraising_updates_public_select on fundraising_updates for select using (true)`,
  `create policy fundraising_updates_admin_insert on fundraising_updates for insert with check (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy fundraising_updates_admin_delete on fundraising_updates for delete using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  // Exista în producție și în rls-setup.sql, dar lipsea de aici: un `db:push`
  // (care șterge toate politicile) nu o recrea, iar editarea unei actualizări
  // rula silențios pe 0 rânduri.
  `create policy fundraising_updates_admin_update on fundraising_updates for update using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  ) with check (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,

  // ---------------------------------------------------------------------
  // Modul „Persoană fizică / Beneficiar" — vezi src/lib/db/schema/beneficiar.ts.
  //
  // Două tipare de acces, pe toate tabelele de mai jos:
  //  1. Staff (owner/admin/member al organizației, inclusiv agentul dedicat —
  //     un agent NU e un rol separat, e doar un membru atribuit unei campanii):
  //     izolare simplă `org_id = app.current_org_id`, CRUD, exact ca
  //     company_notite/donator_notite.
  //  2. Beneficiar: SELECT (și, punctual, INSERT/UPDATE pe acțiunile lui
  //     proprii — mesaj nou, sarcină bifată, „am publicat") scopat pe
  //     `campaign_page_id = app.current_beneficiary_campaign_id` — un GUC NOU,
  //     setat de withBeneficiarSession (src/lib/auth/guard.ts) DUPĂ ce a găsit
  //     rândul din fundraising_beneficiaries după app.current_user_id (același
  //     GUC folosit și de sesiunile de organizație). Beneficiarul nu primește
  //     NICIODATĂ app.current_org_id — nu trebuie confundat cu un membru.
  // ---------------------------------------------------------------------

  `create policy fundraising_beneficiary_invites_tenant_isolation on fundraising_beneficiary_invites
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Acceptare publică prin token — la fel ca invites_token_select/_update.
  `create policy fundraising_beneficiary_invites_token_select on fundraising_beneficiary_invites for select using (
    token = nullif(current_setting('app.beneficiary_invite_token', true), '')
  )`,
  `create policy fundraising_beneficiary_invites_token_update on fundraising_beneficiary_invites for update using (
    token = nullif(current_setting('app.beneficiary_invite_token', true), '')
  )`,

  `create policy fundraising_beneficiaries_tenant_isolation on fundraising_beneficiaries
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Beneficiarul își vede propriul rând (withBeneficiarSession are nevoie să
  // îl citească ÎNAINTE ca GUC-ul de campanie să existe — de-aia e scopat pe
  // app.current_user_id, nu pe app.current_beneficiary_campaign_id).
  `create policy fundraising_beneficiaries_self_select on fundraising_beneficiaries for select using (
    app_user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
  )`,
  // Rândul e creat de acceptBeneficiaryInviteAction, în aceeași tranzacție cu
  // token-ul de invitație validat — la fel ca fundraising_beneficiary_invites,
  // gated de același token, nu de un rol de organizație (beneficiarul nu e
  // încă membru al nimic în acel moment).
  `create policy fundraising_beneficiaries_invite_insert on fundraising_beneficiaries for insert with check (
    nullif(current_setting('app.beneficiary_invite_token', true), '') is not null
  )`,

  `create policy fundraising_campaign_agents_tenant_isolation on fundraising_campaign_agents
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_campaign_agents_beneficiar_select on fundraising_campaign_agents for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_messages_tenant_isolation on fundraising_messages
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_messages_beneficiar_select on fundraising_messages for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,
  `create policy fundraising_messages_beneficiar_insert on fundraising_messages for insert with check (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_invoices_tenant_isolation on fundraising_invoices
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_invoices_beneficiar_select on fundraising_invoices for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_calendar_items_tenant_isolation on fundraising_calendar_items
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_calendar_items_beneficiar_select on fundraising_calendar_items for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_tasks_tenant_isolation on fundraising_tasks
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_tasks_beneficiar_select on fundraising_tasks for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,
  // Beneficiarul poate doar bifa/debifa o sarcină proprie (statusul) — codul
  // (finalizeazaSarcinaBeneficiarAction) trimite un UPDATE limitat la
  // status/completedAt, RLS aici garantează doar scoparea pe campanie.
  `create policy fundraising_tasks_beneficiar_update on fundraising_tasks for update using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_task_attachments_tenant_isolation on fundraising_task_attachments
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_task_attachments_beneficiar_select on fundraising_task_attachments for select using (
    task_id in (
      select id from fundraising_tasks
      where campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
    )
  )`,

  `create policy fundraising_generated_content_tenant_isolation on fundraising_generated_content
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Beneficiarul vede doar materialele aprobate/publicate, nu draft-urile
  // (aprobarea e un pas de control al agentului/staff-ului).
  `create policy fundraising_generated_content_beneficiar_select on fundraising_generated_content for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
    and status in ('aprobat', 'publicat')
  )`,

  // fundraising_media_contacts / fundraising_local_groups: globale per
  // organizație (nu per campanie) — beneficiarul le vede filtrate pe județul
  // PROPRIEI campanii, printr-un mic subselect pe fundraising_pages. Comparația
  // include ȘI org_id al campaniei — fără el, un beneficiar vedea contactele/
  // grupurile TUTUROR organizațiilor din același județ (leak cross-tenant).
  `create policy fundraising_media_contacts_tenant_isolation on fundraising_media_contacts
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_media_contacts_beneficiar_select on fundraising_media_contacts for select using (
    (judet, org_id) = (
      select judet, org_id from fundraising_pages
      where id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
    )
  )`,

  `create policy fundraising_press_releases_tenant_isolation on fundraising_press_releases
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_press_releases_beneficiar_select on fundraising_press_releases for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  `create policy fundraising_press_outreach_history_tenant_isolation on fundraising_press_outreach_history
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,

  `create policy fundraising_local_groups_tenant_isolation on fundraising_local_groups
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy fundraising_local_groups_beneficiar_select on fundraising_local_groups for select using (
    (judet, org_id) = (
      select judet, org_id from fundraising_pages
      where id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
    )
  )`,

  `create policy fundraising_group_posting_history_tenant_isolation on fundraising_group_posting_history
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Beneficiarul marchează „am publicat" pentru un grup — INSERT propriu,
  // scopat pe campania lui (nu poate marca postări pentru altă campanie).
  `create policy fundraising_group_posting_history_beneficiar_insert on fundraising_group_posting_history for insert with check (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,
  `create policy fundraising_group_posting_history_beneficiar_select on fundraising_group_posting_history for select using (
    campaign_page_id = nullif(current_setting('app.current_beneficiary_campaign_id', true), '')::uuid
  )`,

  // fundraising_notifications: scopat pe app_user (nu pe organizație — un
  // agent primește notificări din mai multe campanii/organizații posibil).
  // INSERT e permis oricărei sesiuni autentificate (staff SAU beneficiar) —
  // la fel ca app_users_insert_self, codul (server actions, deja gated de
  // withOrgSession/withBeneficiarSession) controlează cui îi e adresată,
  // RLS nu poate valida asta per-rând fără o subinterogare costisitoare pe
  // fiecare tip posibil de declanșator.
  `create policy fundraising_notifications_self_select on fundraising_notifications for select using (
    app_user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
  )`,
  `create policy fundraising_notifications_self_update on fundraising_notifications for update using (
    app_user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
  )`,
  `create policy fundraising_notifications_insert on fundraising_notifications for insert with check (
    nullif(current_setting('app.current_user_id', true), '') is not null
  )`,

  // fundraising_audit_log: doar admin/owner citesc jurnalul; scris de orice
  // membru autentificat al organizației (agentul care încarcă o factură,
  // de exemplu) — niciodată de beneficiar.
  `create policy fundraising_audit_log_admin_select on fundraising_audit_log for select using (
    org_id in (
      select org_id from memberships
      where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid
        and role in ('owner', 'admin')
    )
  )`,
  `create policy fundraising_audit_log_member_insert on fundraising_audit_log for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,

  // Modulul „Raport de activitate companii" — izolare simplă pe org_id, ca la
  // restul tabelelor CRM; restricția la owner/admin (documente financiare,
  // token-uri Canva) se aplică la nivel de server action (withOrgAdmin), nu RLS.
  `create policy financial_documents_tenant_isolation on financial_documents
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy company_activity_reports_tenant_isolation on company_activity_reports
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy canva_connections_tenant_isolation on canva_connections
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,

  // Modulul KPI generic — toate tabelele org-scoped direct, izolare simplă ca
  // la restul schemei; scoparea Angajat/Manager/Admin Departament (cine vede
  // pe cine ÎN interiorul org-ului) se face în server actions, nu aici (vezi
  // plan: colegi din același org, deja de încredere la nivel RLS).
  `create policy departments_tenant_isolation on departments
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy roluri_tenant_isolation on roluri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy angajati_tenant_isolation on angajati
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_categorii_tenant_isolation on kpi_categorii
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_definitii_tenant_isolation on kpi_definitii
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // kpi_sabloane_itemi / kpi_profiluri_sezoniere_itemi / kpi_funnel_etape nu
  // au org_id propriu (denormalizat) — izolate prin join pe părinte, care e
  // deja org-scoped; fără join direct pe org_id, politica verifică prin EXISTS.
  `create policy kpi_sabloane_tenant_isolation on kpi_sabloane
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_sabloane_itemi_tenant_isolation on kpi_sabloane_itemi
    using      (exists (select 1 from kpi_sabloane s where s.id = kpi_sabloane_itemi.sablon_id and s.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))
    with check (exists (select 1 from kpi_sabloane s where s.id = kpi_sabloane_itemi.sablon_id and s.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))`,
  `create policy kpi_profiluri_sezoniere_tenant_isolation on kpi_profiluri_sezoniere
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_profiluri_sezoniere_itemi_tenant_isolation on kpi_profiluri_sezoniere_itemi
    using      (exists (select 1 from kpi_profiluri_sezoniere p where p.id = kpi_profiluri_sezoniere_itemi.profil_id and p.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))
    with check (exists (select 1 from kpi_profiluri_sezoniere p where p.id = kpi_profiluri_sezoniere_itemi.profil_id and p.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))`,
  `create policy kpi_atribuiri_tenant_isolation on kpi_atribuiri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_valori_tenant_isolation on kpi_valori
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_funnels_tenant_isolation on kpi_funnels
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy kpi_funnel_etape_tenant_isolation on kpi_funnel_etape
    using      (exists (select 1 from kpi_funnels f where f.id = kpi_funnel_etape.funnel_id and f.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))
    with check (exists (select 1 from kpi_funnels f where f.id = kpi_funnel_etape.funnel_id and f.org_id = nullif(current_setting('app.current_org_id', true), '')::uuid))`,
  // Varianta inițială (o singură politică fără "for <comandă>") se aplica
  // implicit la TOATE comenzile — inclusiv update/delete, deci orice membru
  // al org-ului putea modifica/șterge din bază de date rândurile din jurnalul
  // de audit (ex. ascunde o valoare KPI falsificată prin
  // inregistreazaValoareManualaAction). Găsit la audit, înlocuit cu select +
  // insert explicite, FĂRĂ nicio politică de update/delete (refuzate implicit
  // sub FORCE RLS). SELECT rămâne pe tot org-ul (nu doar admin, spre
  // deosebire de fundraising_audit_log) — acest jurnal e folosit și ca
  // istoric propriu, vizibil angajatului ("Istoric" din Atribuiri),
  // autorizarea pe rândul exact fiind deja făcută în server action
  // (verificaAccesAngajat), nu doar prin RLS.
  `create policy kpi_audit_log_tenant_select on kpi_audit_log for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Check-in săptămânal / 1:1 (Faza G): izolare pe organizație; cine vede ce (angajat / manager / admin) se decide în actions.
  `create policy kpi_interactiuni_tenant_isolation on kpi_interactiuni
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Echipă & Performanță: obiective, rezultate-cheie, activități, blocaje, absențe, notificări — izolare pe organizație.
  `create policy obiective_tenant_isolation on obiective
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy obiective_colaboratori_tenant_isolation on obiective_colaboratori
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy obiective_legaturi_tenant_isolation on obiective_legaturi
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy rezultate_cheie_tenant_isolation on rezultate_cheie
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy rezultate_actualizari_tenant_isolation on rezultate_actualizari
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy crm_sarcini_tenant_isolation on crm_sarcini
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy activitati_tenant_isolation on activitati
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy blocaje_tenant_isolation on blocaje
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy angajati_absente_tenant_isolation on angajati_absente
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy performanta_notificari_tenant_isolation on performanta_notificari
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // CRM Persoane fizice: importuri de donații (sursă reversibilă) — izolare pe organizație.
  `create policy donatori_importuri_tenant_isolation on donatori_importuri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy donatii_importate_tenant_isolation on donatii_importate
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Statistici de trafic ale campaniilor: izolare pe organizație (scrierea publică trece prin app.current_org_id, setat de server după ce rezolvă pagina).
  `create policy campaign_page_events_tenant_isolation on campaign_page_events
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Provenința vizitatorilor și atribuirea conversiilor: izolare pe organizație; rândurile fără organizație sunt ale site-ului platformei (vezi documentation/atribuire.sql).
  `create policy atrib_evenimente_tenant_isolation on atrib_evenimente
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy atrib_evenimente_site on atrib_evenimente
    using      (org_id is null and nullif(current_setting('app.atribuire_site', true), '') = 'true')
    with check (org_id is null and nullif(current_setting('app.atribuire_site', true), '') = 'true')`,
  `create policy atrib_evenimente_platforma on atrib_evenimente
    using      (nullif(current_setting('app.platform_admin', true), '') = 'true')
    with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy atrib_conversii_tenant_isolation on atrib_conversii
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy atrib_conversii_site on atrib_conversii
    using      (org_id is null and nullif(current_setting('app.atribuire_site', true), '') = 'true')
    with check (org_id is null and nullif(current_setting('app.atribuire_site', true), '') = 'true')`,
  `create policy atrib_conversii_platforma on atrib_conversii
    using      (nullif(current_setting('app.platform_admin', true), '') = 'true')
    with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  // Centrul de inovare (tabele ale platformei; citirea cere app.inovare_citire, vezi documentation/inovare.sql).
  `create policy inovare_propuneri_platforma on inovare_propuneri using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy inovare_propuneri_citire on inovare_propuneri for select using (nullif(current_setting('app.inovare_citire', true), '') = 'true')`,
  `create policy inovare_propuneri_scriere_org on inovare_propuneri for insert with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy inovare_voturi_platforma on inovare_voturi using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy inovare_voturi_citire on inovare_voturi for select using (nullif(current_setting('app.inovare_citire', true), '') = 'true')`,
  `create policy inovare_voturi_scriere_org on inovare_voturi for insert with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy inovare_voturi_sterge_org on inovare_voturi for delete using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy inovare_evenimente_platforma on inovare_evenimente using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy inovare_raportari_platforma on inovare_raportari using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy inovare_raportari_scriere_org on inovare_raportari for insert with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Calendarul intern de programări (tabele ale platformei, fără org_id; vezi documentation/programari.sql).
  `create policy programari_config_platforma on programari_config using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy programari_config_publica on programari_config for select using (nullif(current_setting('app.programari_public', true), '') = 'true')`,
  `create policy programari_tipuri_platforma on programari_tipuri using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy programari_tipuri_publica on programari_tipuri for select using (nullif(current_setting('app.programari_public', true), '') = 'true')`,
  `create policy programari_disponibilitate_platforma on programari_disponibilitate using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy programari_disponibilitate_publica on programari_disponibilitate for select using (nullif(current_setting('app.programari_public', true), '') = 'true')`,
  `create policy programari_exceptii_platforma on programari_exceptii using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy programari_exceptii_publica on programari_exceptii for select using (nullif(current_setting('app.programari_public', true), '') = 'true')`,
  `create policy programari_platforma on programari using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy programari_publica on programari using (nullif(current_setting('app.programari_public', true), '') = 'true') with check (nullif(current_setting('app.programari_public', true), '') = 'true')`,
  // Panoul voluntarilor: izolare pe organizație.
  `create policy volunteer_visitors_tenant_isolation on volunteer_visitors
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_shares_tenant_isolation on volunteer_shares
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_missions_tenant_isolation on volunteer_missions
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_featured_tenant_isolation on volunteer_featured
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_campaign_settings_tenant_isolation on volunteer_campaign_settings
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_panel_links_tenant_isolation on volunteer_panel_links
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Voluntari: sarcini online, activități pe teren, înscrieri, ore și raportări.
  `create policy volunteer_tasks_tenant_isolation on volunteer_tasks
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_task_engagements_tenant_isolation on volunteer_task_engagements
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_activities_tenant_isolation on volunteer_activities
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_shifts_tenant_isolation on volunteer_shifts
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_signups_tenant_isolation on volunteer_signups
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_reports_tenant_isolation on volunteer_reports
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy volunteer_activities_coordinator_lookup on volunteer_activities for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Panoul voluntarilor: ruta publică /voluntar/<cod> rezolvă codul → organizație sub app.public_lookup (doar SELECT);
  // restul lucrului se face cu app.current_org_id setat de server după verificarea codului.
  `create policy volunteer_panel_links_public_lookup on volunteer_panel_links for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Granturi: registrul cererilor de finanțare și dosarul standard al organizației.
  `create policy granturi_tenant_isolation on granturi
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy granturi_dosar_tenant_isolation on granturi_dosar
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Performanța reclamelor: costuri, legături campanie ↔ cod UTM, contextul de atribuire al donațiilor, istoricul importurilor și al linkurilor.
  `create policy reclame_costuri_tenant_isolation on reclame_costuri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy reclame_campanii_tenant_isolation on reclame_campanii
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy reclame_importuri_tenant_isolation on reclame_importuri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy donatie_atribuiri_tenant_isolation on donatie_atribuiri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy reclame_linkuri_tenant_isolation on reclame_linkuri
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy reclame_conexiuni_tenant_isolation on reclame_conexiuni
    using      (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy reclame_conexiuni_cron_citire on reclame_conexiuni for select using (
    nullif(current_setting('app.public_lookup', true), '') = 'true'
  )`,
  // Notificări pe e-mail oprite de utilizator: citite și scrise din rute publice (link semnat), „Contul meu” și cron, cu predicat explicit pe user_id.
  `create policy notificari_oprite_public_lookup on notificari_oprite for all
    using (nullif(current_setting('app.public_lookup', true), '') = 'true')
    with check (nullif(current_setting('app.public_lookup', true), '') = 'true')`,
  // Feedback de la utilizatori: organizația citește și adaugă; echipa platformei citește și răspunde peste toate (app.platform_admin).
  `create policy feedback_platforma_citire on feedback_platforma for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy feedback_platforma_adaugare on feedback_platforma for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  `create policy feedback_platforma_admin on feedback_platforma for all
    using (nullif(current_setting('app.platform_admin', true), '') = 'true')
    with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy kpi_audit_log_member_insert on kpi_audit_log for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
  )`,
  // Acces de suport acordat de organizație echipei platformei + erori fără date personale (documentation/suport-acces.sql).
  `create policy suport_acces_org_citire on suport_acces for select using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy suport_acces_org_acordare on suport_acces for insert with check (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
    and org_id in (select org_id from memberships where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid and role in ('owner', 'admin'))
  )`,
  `create policy suport_acces_org_retragere on suport_acces for update
    using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
      and org_id in (select org_id from memberships where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid and role in ('owner', 'admin')))
    with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
      and org_id in (select org_id from memberships where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid and role in ('owner', 'admin')))`,
  `create policy suport_acces_platforma_citire on suport_acces for select using (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy erori_aplicatie_org_scriere on erori_aplicatie for insert with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy erori_aplicatie_org_citire on erori_aplicatie for select using (
    org_id = nullif(current_setting('app.current_org_id', true), '')::uuid
    and org_id in (select org_id from memberships where user_id = nullif(current_setting('app.current_user_id', true), '')::uuid and role in ('owner', 'admin'))
  )`,
  `create policy erori_aplicatie_org_curatare on erori_aplicatie for delete using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy erori_aplicatie_platforma_citire on erori_aplicatie for select using (
    nullif(current_setting('app.platform_admin', true), '') = 'true' and exists (
      select 1 from suport_acces s where s.org_id = erori_aplicatie.org_id and s.retras_la is null and s.expira_la > now()
    )
  )`,
  // Personalizarea dashboardului (documentation/personalizare-organizatie.sql): membrii citesc, doar echipa platformei scrie.
  `create policy org_personalizare_membri_citire on org_personalizare for select using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  `create policy org_personalizare_platforma on org_personalizare for all using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy org_personalizare_note_platforma on org_personalizare_note for all using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  // Registrul de timp (documentation/personalizare-organizatie.sql): platforma scrie, membrii citesc doar dacă pagina „Timp alocat” e activată; tarifele doar platforma.
  `create policy org_timp_platforma on org_timp for all using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  `create policy org_timp_membri_citire on org_timp for select using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid and (pornit_la is null or oprit_la is not null) and exists (select 1 from org_personalizare p where p.org_id = org_timp.org_id and p.config ->> 'arataTimp' = 'true'))`,
  `create policy org_timp_tarife_platforma on org_timp_tarife for all using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  // Prospectare de decidenți (documentation/prospectare.sql): izolare pe organizație.
  ...["prospectare_chei", "prospectare_candidati", "prospectare_jurnal", "prospectare_suprimati", "parcursuri_donatori", "parcursuri_trimiteri", "ai_consum", "ai_setari", "donatie_surse"].map(
    (t) => `create policy ${t}_tenant_isolation on ${t} using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  ),
  // Deep Search decidenți / „Caută pe internet (AI)” (documentation/deep-search-ai.sql): izolare pe organizație.
  `create policy deep_search_ai_tenant_isolation on deep_search_ai using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Câmpuri personalizate, chei API și webhook-uri (documentation/api-campuri.sql): izolare pe organizație; cheile API se pot căuta și după hash (app.api_cheie_hash).
  ...["campuri_personalizate", "api_chei", "webhook_endpointuri", "webhook_livrari"].map(
    (t) => `create policy ${t}_tenant_isolation on ${t} using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  ),
  `create policy api_chei_cautare on api_chei for select using (hash = nullif(current_setting('app.api_cheie_hash', true), ''))`,
  // Evenimentele Waalaxy (documentation/waalaxy-outreach.sql): izolare pe organizație.
  `create policy outreach_evenimente_tenant_isolation on outreach_evenimente using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Dubluri respinse (documentation/donatori-igiena.sql): izolare pe organizație.
  `create policy dubluri_respinse_tenant_isolation on dubluri_respinse using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  // Lead-uri de pe site (documentation/interese-ong.sql): formularul public (app.interes_site) și echipa platformei (app.platform_admin).
  `create policy interese_ong_site on interese_ong using (nullif(current_setting('app.interes_site', true), '') = 'true') with check (nullif(current_setting('app.interes_site', true), '') = 'true')`,
  `create policy interese_ong_admin on interese_ong using (nullif(current_setting('app.platform_admin', true), '') = 'true') with check (nullif(current_setting('app.platform_admin', true), '') = 'true')`,
  // Agentul email (documentation/agent-email.sql): izolare pe organizație; pixelul de deschidere (fără sesiune) vede și actualizează doar rândul cu tokenul din app.agent_pixel.
  ...["agent_email_conturi", "agent_email_mesaje", "agent_email_raspunsuri", "agent_email_pdf", "agent_email_contor", "agent_email_setari"].map(
    (t) => `create policy ${t}_tenant_isolation on ${t} using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  ),
  `create policy agent_email_mesaje_pixel_citire on agent_email_mesaje for select using (pixel is not null and pixel = nullif(current_setting('app.agent_pixel', true), ''))`,
  `create policy agent_email_mesaje_pixel_actualizare on agent_email_mesaje for update using (pixel is not null and pixel = nullif(current_setting('app.agent_pixel', true), '')) with check (pixel is not null and pixel = nullif(current_setting('app.agent_pixel', true), ''))`,
  // Influenceri (documentation/influenceri.sql + influenceri-rls-v2.sql): izolare pe organizatie; ruta publica /r/<cod> (fara sesiune) vede si numara clicul DOAR pe linkul cu codul din app.link_slug.
  ...["influenceri", "influenceri_activitati", "influenceri_linkuri", "influenceri_clicuri", "influenceri_excluderi"].map(
    (t) => `create policy ${t}_tenant_isolation on ${t} using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  ),
  `create policy influenceri_linkuri_public_lookup on influenceri_linkuri for select using (slug = nullif(current_setting('app.link_slug', true), ''))`,
  `create policy influenceri_clicuri_public_select on influenceri_clicuri for select using (exists (select 1 from influenceri_linkuri l where l.id = influenceri_clicuri.link_id and l.org_id = influenceri_clicuri.org_id and l.slug = nullif(current_setting('app.link_slug', true), '')))`,
  `create policy influenceri_clicuri_public_insert on influenceri_clicuri for insert with check (exists (select 1 from influenceri_linkuri l where l.id = influenceri_clicuri.link_id and l.org_id = influenceri_clicuri.org_id and l.slug = nullif(current_setting('app.link_slug', true), '')))`,
  `create policy influenceri_clicuri_public_update on influenceri_clicuri for update using (exists (select 1 from influenceri_linkuri l where l.id = influenceri_clicuri.link_id and l.org_id = influenceri_clicuri.org_id and l.slug = nullif(current_setting('app.link_slug', true), ''))) with check (exists (select 1 from influenceri_linkuri l where l.id = influenceri_clicuri.link_id and l.org_id = influenceri_clicuri.org_id and l.slug = nullif(current_setting('app.link_slug', true), '')))`,
  // Analize AI (documentation/analize-ai.sql): reclame și ONG-uri; izolare pe organizație.
  ...["analize_reclame", "analize_ong"].map(
    (t) => `create policy ${t}_tenant_isolation on ${t} using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid) with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)`,
  ),
];

const FORCE_TABLES = [
  "certificate_verificari",
  "organizations",
  "platform_payments",
  "memberships",
  "app_users",
  "companies",
  "contacts",
  "crm_kv",
  "company_sponsorizari",
  "company_notite",
  "company_stage_log",
  "apeluri",
  "invites",
  "formular230_submissions",
  "formular230_beneficiari",
  "formular230_campanii_email",
  "formular230_destinatari",
  "email_suppression",
  "org_creari_registru",
  "platform_payments_arhiva",
  "fundraising_pages",
  "fundraising_donations",
  "donatori_reali",
  "donator_notite",
  "fundraising_updates",
  "fundraising_beneficiary_invites",
  "fundraising_beneficiaries",
  "fundraising_campaign_agents",
  "fundraising_messages",
  "fundraising_invoices",
  "fundraising_calendar_items",
  "fundraising_tasks",
  "fundraising_task_attachments",
  "fundraising_generated_content",
  "fundraising_media_contacts",
  "fundraising_press_releases",
  "fundraising_press_outreach_history",
  "fundraising_local_groups",
  "fundraising_group_posting_history",
  "fundraising_notifications",
  "fundraising_audit_log",
  "financial_documents",
  "company_activity_reports",
  "canva_connections",
  "departments",
  "roluri",
  "angajati",
  "kpi_categorii",
  "kpi_definitii",
  "kpi_sabloane",
  "kpi_sabloane_itemi",
  "kpi_profiluri_sezoniere",
  "kpi_profiluri_sezoniere_itemi",
  "kpi_atribuiri",
  "kpi_valori",
  "kpi_funnels",
  "kpi_funnel_etape",
  "kpi_audit_log",
  "kpi_interactiuni",
  "volunteer_visitors",
  "volunteer_shares",
  "volunteer_missions",
  "volunteer_featured",
  "volunteer_campaign_settings",
  "volunteer_panel_links",
  "volunteer_tasks",
  "volunteer_task_engagements",
  "volunteer_activities",
  "volunteer_shifts",
  "volunteer_signups",
  "volunteer_reports",
  "obiective",
  "obiective_colaboratori",
  "obiective_legaturi",
  "rezultate_cheie",
  "rezultate_actualizari",
  "activitati",
  "crm_sarcini",
  "blocaje",
  "angajati_absente",
  "performanta_notificari",
  "donatori_importuri",
  "donatii_importate",
  "campaign_page_events",
  "atrib_evenimente",
  "inovare_propuneri",
  "inovare_voturi",
  "inovare_evenimente",
  "inovare_raportari",
  "programari_config",
  "programari_tipuri",
  "programari_disponibilitate",
  "programari_exceptii",
  "programari",
  "atrib_conversii",
  "granturi",
  "granturi_dosar",
  "feedback_platforma",
  "reclame_costuri",
  "reclame_campanii",
  "reclame_importuri",
  "donatie_atribuiri",
  "reclame_linkuri",
  "reclame_conexiuni",
  "notificari_oprite",
  "suport_acces",
  "erori_aplicatie",
  "org_personalizare",
  "org_personalizare_note",
  "org_timp",
  "org_timp_tarife",
  "prospectare_chei",
  "prospectare_candidati",
  "prospectare_jurnal",
  "prospectare_suprimati",
  "deep_search_ai",
  "parcursuri_donatori",
  "parcursuri_trimiteri",
  "interese_ong",
  "dubluri_respinse",
  "campuri_personalizate",
  "api_chei",
  "webhook_endpointuri",
  "webhook_livrari",
  "outreach_evenimente",
  "ai_consum",
  "donatie_surse",
  "ai_setari",
  "agent_email_conturi",
  "agent_email_mesaje",
  "agent_email_raspunsuri",
  "agent_email_pdf",
  "agent_email_contor",
  "agent_email_setari",
  "influenceri",
  "influenceri_activitati",
  "influenceri_linkuri",
  "influenceri_clicuri",
  "influenceri_excluderi",
  "analize_reclame",
  "analize_ong",
];

try {
  for (const t of FORCE_TABLES) {
    // ENABLE + FORCE, în această ordine — FORCE fără ENABLE e un no-op tăcut
    // în Postgres (nicio eroare, pur și simplu politicile nu se aplică deloc).
    // `db:push` (drizzle-kit) emite ENABLE automat din `.enableRLS()` în
    // schemă, dar tabelele create prin scriptul one-off (sandbox-ul blochează
    // db:push ca "Production Deploy") NU treceau niciodată prin el — găsit
    // la audit: toate cele 17 tabele adăugate în această sesiune aveau FORCE
    // dar RLS efectiv dezactivat. IF NOT ENABLED face comanda idempotentă.
    await sql.unsafe(`alter table ${t} enable row level security`);
    await sql.unsafe(`alter table ${t} force row level security`);
  }
  let created = 0;
  for (const stmt of POLICIES) {
    try {
      await sql.unsafe(stmt);
      created++;
    } catch (e) {
      if (!/already exists/i.test(e.message)) throw e;
    }
  }
  const [{ count }] = await sql`select count(*)::int from pg_policies where schemaname = 'public'`;
  console.log(`RLS OK — ${created} politici (re)create, ${count} politici active în total.`);
} finally {
  await sql.end();
}
