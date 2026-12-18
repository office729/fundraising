import { test } from "node:test";
import assert from "node:assert/strict";

const F = await import("../src/app/(app)/[orgSlug]/crm/companii/lib/filtre-extra.ts");

test("lista fără niciun parametru se cere cu r=1, ca să nu fie readusă lista memorată", () => {
  assert.equal(F.adresaLista("/org/crm/companii", new URLSearchParams()), "/org/crm/companii?r=1");
});

test("cu filtre sau pagină, adresa rămâne cea cu parametri", () => {
  assert.equal(F.adresaLista("/org/crm/companii", new URLSearchParams("marcaj=sunat")), "/org/crm/companii?marcaj=sunat");
  assert.equal(F.adresaLista("/org/crm/companii", new URLSearchParams("pagina=3")), "/org/crm/companii?pagina=3");
});

test("r=1 nu se memorează ca listă", () => {
  assert.equal(F.curataQsLista("r=1"), "");
});
