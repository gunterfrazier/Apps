// What's kept when a device that worked offline reconnects (offlineChoice in src/js/70b-offline.js).
// Run: node test/offline.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const src = readFileSync(new URL("../src/js/70b-offline.js", import.meta.url), "utf8");
const start = src.indexOf("const LOCAL_WINS"), end = src.indexOf("\nconst Offline = {", start);
const offlineChoice = new Function(`${src.slice(start, end)}; return offlineChoice;`)();
let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log(`ok ${name}`); };

check("a record nobody changed here takes the server's version", () => assert.equal(offlineChoice("events", "A", "B", "A"), "server"));
check("a record made here while offline is kept and sent", () => assert.equal(offlineChoice("checkins", "A", undefined, undefined), "local"));
check("a record changed only here is kept", () => assert.equal(offlineChoice("docs", "B", "A", "A"), "local"));
check("changed in both places: the server's version for an ordinary record", () => assert.equal(offlineChoice("docs", "B", "C", "A"), "server"));
check("changed in both places: this device wins for a check-in", () => assert.equal(offlineChoice("checkins", "B", "C", "A"), "local"));
check("changed in both places: this device wins for who was here", () => assert.equal(offlineChoice("presence", "B", "C", "A"), "local"));
check("deleted on the server, changed here: stays deleted for an ordinary record", () => assert.equal(offlineChoice("news", "B", undefined, "A"), "server"));
check("deleted on the server, a pickup recorded here: the pickup is kept", () => assert.equal(offlineChoice("checkins", "B", undefined, "A"), "local"));
console.log(`${pass} passed`);
