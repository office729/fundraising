-- Sarcini și follow-up (CRM → Task-uri, fișa firmei, lista de companii și calendar). Aditiv și idempotent; aplicat cu scripts/aplica-sarcini.mjs (rol migrator).
--
-- O sarcină are un tip (apel, email, întâlnire, follow-up, altceva), o zi (și opțional o oră), eventual firma și persoana de contact, un responsabil și starea
-- deschisă / făcută. Notele pot conține date personale: rândurile sunt izolate pe organizație (RLS forțat) și dispar odată cu firma sau organizația.
create table if not exists crm_sarcini (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  tip text not null default 'followup' check (tip in ('apel', 'email', 'intalnire', 'followup', 'altceva')),
  titlu text not null,
  nota text,
  scadenta date not null,
  ora text check (ora is null or ora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  company_id uuid references companies(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  responsabil_id uuid references app_users(id) on delete set null,
  stare text not null default 'deschisa' check (stare in ('deschisa', 'facuta')),
  facuta_la timestamptz,
  creat_de uuid references app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists crm_sarcini_org_stare_idx on crm_sarcini (org_id, stare, scadenta);
create index if not exists crm_sarcini_company_idx on crm_sarcini (company_id);

grant select, insert, update, delete on crm_sarcini to app_user;

alter table crm_sarcini enable row level security;
alter table crm_sarcini force row level security;
drop policy if exists crm_sarcini_tenant_isolation on crm_sarcini;
create policy crm_sarcini_tenant_isolation on crm_sarcini
  using (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid)
  with check (org_id = nullif(current_setting('app.current_org_id', true), '')::uuid);
