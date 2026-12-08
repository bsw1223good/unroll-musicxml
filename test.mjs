import { readFileSync } from "node:fs";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import assert from "node:assert/strict";
import { unrollDocument, playOrder } from "./core.js";
import { readMxl } from "./mxl.js";
const ab = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const STEPS = "CDEFGAB";
const expected = JSON.parse(readFileSync("fixtures/expected_handwritten.json", "utf8"));
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error("FAIL:", name); throw e; } };
const parse = (s) => new DOMParser().parseFromString(s, "application/xml");
const seqOf = (doc) => Array.from(doc.getElementsByTagName("part")[0].getElementsByTagName("measure")).map(m => { const p = m.getElementsByTagName("pitch")[0]; return STEPS.indexOf(p.getElementsByTagName("step")[0].textContent) + 7 * (+p.getElementsByTagName("octave")[0].textContent - 4) + 1; });
for (const [k, exp] of Object.entries(expected)) {
  t(`oracle ${k}`, () => {
    const r = unrollDocument(parse(readFileSync(`fixtures/${k}.musicxml`, "utf8")));
    assert.deepEqual(r.order.map(i => i + 1), exp);
    assert.deepEqual(seqOf(r.doc), exp);
    const xml = new XMLSerializer().serializeToString(r.doc);
    assert.doesNotMatch(xml, /<repeat |<ending |dacapo=|dalsegno=|tocoda=|fine=|<segno\/>|<coda\/>/);
    for (const part of Array.from(r.doc.getElementsByTagName("part"))) { const nums = Array.from(part.getElementsByTagName("measure")).map(m => m.getAttribute("number")); assert.deepEqual(nums, exp.map((_, i) => String(i + 1))); }
    const conv = r.warnings.filter(w => /last numbered ending/.test(w)).length; assert.equal(conv, k === "dc_al_coda_voltas" ? 1 : 0); assert.equal(r.warnings.length, conv);
  });
}
t("no repeats → unchanged order", () => assert.deepEqual(playOrder([{}, {}, {}].map(() => ({ forward:false, backward:false, times:2, endingStart:null, endingStop:false, segno:null, coda:null, fine:false, dacapo:false, dalsegno:null, tocoda:null }))).order, [0, 1, 2]));
t("timewise rejected", () => assert.throws(() => unrollDocument(parse('<score-timewise/>')), /timewise/));
t("not musicxml rejected", () => assert.throws(() => unrollDocument(parse('<html/>')), /Not a MusicXML/));
t("D.S. without segno rejected", () => { const base = { forward:false, backward:false, times:2, endingStart:null, endingStop:false, segno:null, coda:null, fine:false, dacapo:false, dalsegno:null, tocoda:null }; assert.throws(() => playOrder([base, { ...base, dalsegno: "s1" }, base]), /No segno sign/); });
const src = readFileSync("fixtures/ds_al_coda.musicxml", "utf8");
await (async () => {
  assert.equal(await readMxl(ab("fixtures/ds_al_coda.mxl"), { parseXml: (x) => parse(x) }), src); n++;
  assert.equal(await readMxl(ab("fixtures/stored_nocontainer.mxl"), { parseXml: (x) => parse(x) }), src); n++;
  await assert.rejects(readMxl(ab("fixtures/not_zip.mxl"), { parseXml: (x) => parse(x) }), /not a valid ZIP/); n++;
  const r = unrollDocument(parse(await readMxl(ab("fixtures/ds_al_coda.mxl"), { parseXml: (x) => parse(x) }))); assert.deepEqual(r.order.map(i => i + 1), expected.ds_al_coda); n++;
})();
console.log(`ALL OK (${n} tests)`);
