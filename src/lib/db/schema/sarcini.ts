import { date, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { appUsers } from "./app-users";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { organizations } from "./organizations";

// Sarcini și follow-up: ce e de făcut, când, pentru ce firmă și cine. Vezi documentation/sarcini.sql (RLS, constrângeri) și lib/sarcini.ts (reguli).
export const sarcini = pgTable(
  "crm_sarcini",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    tip: text("tip").notNull().default("followup"),
    titlu: text("titlu").notNull(),
    nota: text("nota"),
    scadenta: date("scadenta").notNull(),
    ora: text("ora"),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    responsabilId: uuid("responsabil_id").references(() => appUsers.id, { onDelete: "set null" }),
    stare: text("stare").notNull().default("deschisa"),
    facutaLa: timestamp("facuta_la", { withTimezone: true }),
    creatDe: uuid("creat_de").references(() => appUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("crm_sarcini_org_stare_idx").on(t.orgId, t.stare, t.scadenta), index("crm_sarcini_company_idx").on(t.companyId)],
).enableRLS();
