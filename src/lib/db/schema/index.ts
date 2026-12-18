// Schema Drizzle a bazei de date Alexandrit.
// Tabele de platformă (organizații, membri) aici; tabelele de date ale
// fiecărui instrument (crm-pj, crm-pf etc.) se adaugă câte un fișier nou,
// fiecare cu coloană org_id + politică RLS de izolare (Faza 2+).

export * from "./enums";
export * from "./app-users";
export * from "./organizations";
export * from "./memberships";
export * from "./invites";
export * from "./companies";
export * from "./company-crm";
export * from "./contacts";
export * from "./crm-kv";
export * from "./formular230";
export * from "./fundraising-pages";
export * from "./beneficiar";
export * from "./platform-payments";
export * from "./auth-rate-limits";
export * from "./rapoarte-companii";
export * from "./kpi";
export * from "./voluntari-panou";
export * from "./voluntari-activitati";
export * from "./donatori-pf";
export * from "./performanta";
export * from "./certificate-verificari";
export * from "./campanie-evenimente";
export * from "./atribuire";
export * from "./programari";
export * from "./inovare";
export * from "./granturi";
export * from "./feedback";
export * from "./reclame";
export * from "./notificari-oprite";
export * from "./suport";
export * from "./org-personalizare";
export * from "./prospectare";
export * from "./deep-search-ai";
export * from "./parcursuri";
export * from "./interese";
export * from "./dubluri";
export * from "./api-campuri";
export * from "./outreach";
export * from "./ai-org";
export * from "./agent-email";
export * from "./influenceri";
export * from "./analize-ai";
export * from "./surse-donatii";
export * from "./sarcini";
