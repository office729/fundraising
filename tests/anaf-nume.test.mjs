import { test } from "node:test";
import assert from "node:assert/strict";

const A = await import("../src/lib/anaf.ts");

test("numele din CRM și denumirea ANAF: aceeași firmă în ciuda formei juridice, punctuației și diacriticelor", () => {
  assert.equal(A.numeAsemanatoare("ALBERTEMMA SRL", "ALBERTEMMA S.R.L."), true);
  assert.equal(A.numeAsemanatoare("Tehno Soluții", "TEHNO SOLUTII SRL"), true);
  assert.equal(A.numeAsemanatoare("DOLY-COM DISTRIBUTIE SRL", "DOLY COM DISTRIBUŢIE S.R.L."), true);
  assert.equal(A.numeAsemanatoare("Elsaco Solutions", "ELSACO SOLUTIONS SA"), true);
});

test("o altă firmă cere confirmare", () => {
  assert.equal(A.numeAsemanatoare("ALBERTEMMA SRL", "DEDEMAN SRL"), false);
  assert.equal(A.numeAsemanatoare("Nord Est Servicii SRL", "Agro Development SA"), false);
  assert.equal(A.numeAsemanatoare("SRL", "SA"), false, "doar forma juridică nu e nume");
  assert.equal(A.numeAsemanatoare("", "X SRL"), false);
});

test("curățarea CUI-ului scris de mână", () => {
  assert.equal(A.curataCui(" ro 18480050 "), "18480050");
  assert.equal(A.curataCui("RO-18.480.050"), "18480050");
  assert.equal(A.curataCui("abc"), "");
});
