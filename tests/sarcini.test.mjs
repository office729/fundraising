import { test } from "node:test";
import assert from "node:assert/strict";

const S = await import("../src/lib/sarcini.ts");

const baza = { tip: "apel", titlu: "  Sun înapoi  ", scadenta: "2027-01-15", ora: "14:30" };

test("o sarcină validă se curăță și păstrează datele", () => {
  const r = S.valideazaSarcina({ ...baza, companyId: "a13a2dc0-71b2-4f03-871f-e0ce019abeed", contactId: "nu-e-uuid", nota: " " });
  assert.equal(r.ok, true);
  assert.equal(r.sarcina.titlu, "Sun înapoi");
  assert.equal(r.sarcina.ora, "14:30");
  assert.equal(r.sarcina.companyId, "a13a2dc0-71b2-4f03-871f-e0ce019abeed");
  assert.equal(r.sarcina.contactId, null, "id strâmb = fără");
  assert.equal(r.sarcina.nota, null);
});

test("titlu, dată sau oră greșite se refuză; tipul necunoscut devine follow-up", () => {
  assert.deepEqual(S.valideazaSarcina({ ...baza, titlu: "   " }), { ok: false, motiv: "titlu" });
  for (const d of ["", "15.01.2027", "2027-02-30", "1999-01-01", "3000-01-01", null]) assert.deepEqual(S.valideazaSarcina({ ...baza, scadenta: d }), { ok: false, motiv: "data" }, String(d));
  for (const o of ["24:00", "9:00", "14.30", "aa:bb"]) assert.deepEqual(S.valideazaSarcina({ ...baza, ora: o }), { ok: false, motiv: "ora" }, o);
  assert.equal(S.valideazaSarcina({ ...baza, ora: "" }).sarcina.ora, null);
  assert.equal(S.valideazaSarcina({ ...baza, tip: "altul" }).sarcina.tip, "followup");
  assert.equal(S.valideazaSarcina({ ...baza, titlu: "x".repeat(500) }).sarcina.titlu.length, S.MAX_TITLU);
});

test("zile rapide și grupare pe termene", () => {
  assert.equal(S.ziuaPeste("2027-01-31", 1), "2027-02-01");
  assert.equal(S.ziuaPeste("2027-03-27", 7), "2027-04-03");
  const azi = "2027-01-15";
  assert.equal(S.grupSarcina({ stare: "deschisa", scadenta: "2027-01-14" }, azi), "intarziata");
  assert.equal(S.grupSarcina({ stare: "deschisa", scadenta: azi }, azi), "azi");
  assert.equal(S.grupSarcina({ stare: "deschisa", scadenta: "2027-01-16" }, azi), "programata");
  assert.equal(S.grupSarcina({ stare: "facuta", scadenta: "2027-01-01" }, azi), "facuta");
});
