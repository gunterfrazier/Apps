// The CSV reader for Admin, Import (47d-import.js) and the encryption for backups and Sunday Packs (78b-local-vault.js).
// Run: node test/import-vault.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const piece = (file, from, to) => { const s = readFileSync(new URL(`../src/js/${file}`, import.meta.url), "utf8"); const a = s.indexOf(from), b = s.indexOf(to, a); return s.slice(a, b); };
const parseCsv = new Function(`${piece("47d-import.js", "function parseCsv(", "\nconst IMPORT_TYPES")}; return parseCsv;`)();
const V = new Function(`const VAULT_FORMAT = "ofc-vault";\n${piece("78b-local-vault.js", "const b64 =", "function vaultDb()")}\n${piece("78b-local-vault.js", "const importKey =", "\n// ----- What goes in")}; return { keyToWords, wordsToKey, keyId, sealVault, openVault, importKey };`)();
let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log(`ok ${name}`); };

await check("CSV: quotes, commas and line breaks inside a field, and a byte-order mark", () => {
  const rows = parseCsv('﻿Name,Notes,Phone\r\n"Bell, Marcus","Said ""hi""\nthen left",555-0101\nNora Bell,,\n\n');
  assert.deepEqual(rows, [["Name", "Notes", "Phone"], ["Bell, Marcus", 'Said "hi"\nthen left', "555-0101"], ["Nora Bell", "", ""]]);
});
await check("recovery key: 52 characters that turn back into the same key, forgiving O for 0 and dashes", () => {
  const raw = crypto.getRandomValues(new Uint8Array(32)), words = V.keyToWords(raw);
  assert.equal(words.replace(/-/g, "").length, 52);
  assert.deepEqual([...V.wordsToKey(words.toLowerCase().replace(/0/g, "O"))], [...raw]);
  assert.equal(V.wordsToKey("ABCD-EFGH"), null);
});
const raw = crypto.getRandomValues(new Uint8Array(32)), words = V.keyToWords(raw), id = await V.keyId(raw), key = await V.importKey(raw);
const text = await V.sealVault(key, id, { kind: "sunday-pack", churchName: "Riverside", expires: "2026-12-07T00:00:00Z" }, { families: [{ name: "Bell", kids: [{ name: "Eli", allergies: "Peanuts" }] }] });
await check("a sealed file opens with its recovery key and keeps nothing readable but the label", async () => {
  assert.ok(!text.includes("Peanuts") && !text.includes("Eli"));
  const { meta, data } = await V.openVault(text, words);
  assert.equal(meta.kind, "sunday-pack");
  assert.equal(data.families[0].kids[0].allergies, "Peanuts");
});
await check("the wrong key, or a changed label, won't open it", async () => {
  await assert.rejects(V.openVault(text, V.keyToWords(crypto.getRandomValues(new Uint8Array(32)))), /different set/);
  const tampered = JSON.stringify({ ...JSON.parse(text), expires: "2030-01-01T00:00:00Z" });
  await assert.rejects(V.openVault(tampered, words), /couldn't be opened/);
});
console.log(`${pass} passed`);
