import { test } from "node:test";
import assert from "node:assert/strict";

const M = await import("../src/lib/companii-marcaje.ts");

test("sunt trei marcaje: am sunat, nu vrea contactată, nu am decidentul", () => {
  assert.deepEqual([...M.MARCAJE_CONTACT], ["sunat", "refuz", "faraDecident"]);
  for (const k of M.MARCAJE_CONTACT) {
    assert.equal(M.esteMarcajContact(k), true);
    for (const limba of ["ro", "en"]) assert.ok(M.TEXTE_MARCAJE[limba][k].bifat && M.TEXTE_MARCAJE[limba][k].nebifat, `${limba}/${k}`);
  }
  for (const x of ["cald", "", null, 1, "__proto__"]) assert.equal(M.esteMarcajContact(x), false);
});

test("marcajele se citesc din extra; orice valoare ciudată înseamnă nebifat", () => {
  const la = "2026-12-18T09:00:00.000Z";
  assert.deepEqual(M.citesteMarcaje({ marcaje: { sunat: la } }), { sunat: la, refuz: null, faraDecident: null });
  for (const extra of [null, undefined, "x", {}, { marcaje: null }, { marcaje: "da" }, { marcaje: { sunat: true, refuz: "nu-e-data" } }])
    assert.deepEqual(M.citesteMarcaje(extra), { sunat: null, refuz: null, faraDecident: null }, JSON.stringify(extra));
});
