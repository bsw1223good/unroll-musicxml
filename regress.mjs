// REG-01..32 regression tests requested in GPT review R1. Run: node regress.mjs
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import assert from "node:assert/strict";
import { unrollDocument, UnsupportedError, LIMITS } from "./core.js";
import { readMxl, crc32, MxlError } from "./mxl.js";

let n = 0; const t = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error("FAIL:", name); throw e; } };
const parse = (s) => new DOMParser().parseFromString(s, "application/xml");
const STEPS = "CDEFGAB";
const note = (i, dur = 4, type = "whole") => `<note><pitch><step>${STEPS[i % 7]}</step><octave>${4 + Math.floor(i / 7)}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`;
const ATTR0 = `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`;
// measures: [{pre, post, body, attrs, num, implicit}] ; parts: number of parts (same structure, different pitch offset)
function score(ms, parts = 1, partBody) {
  const pl = Array.from({ length: parts }, (_, p) => `<score-part id="P${p + 1}"><part-name>P${p + 1}</part-name></score-part>`).join("");
  const body = Array.from({ length: parts }, (_, p) => `<part id="P${p + 1}">` + ms.map((m, i) => `<measure number="${m.num ?? i + 1}"${m.implicit ? ' implicit="yes"' : ""}>${i === 0 ? ATTR0 : ""}${m.attrs || ""}${m.pre || ""}${partBody ? partBody(p, i) : (m.body ?? note(i + p * 10))}${m.post || ""}</measure>`).join("") + "</part>").join("");
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>${pl}</part-list>${body}</score-partwise>`;
}
const FWD = '<barline location="left"><repeat direction="forward"/></barline>';
const BWD = (x = "") => `<barline location="right"><repeat direction="backward"${x}/></barline>`;
const ES = (num, loc = "left") => `<barline location="${loc}"><ending number="${num}" type="start"/></barline>`;
const EE = (num, type = "stop") => `<barline location="right"><ending number="${num}" type="${type}"/></barline>`;
const DIR = (words, sound) => `<direction><direction-type><words>${words}</words></direction-type><sound ${sound}/></direction>`;
const SEGNO = (id = "s1") => `<direction><direction-type><segno/></direction-type><sound segno="${id}"/></direction>`;
const CODA = (id = "c1") => `<direction><direction-type><coda/></direction-type><sound coda="${id}"/></direction>`;
const strictParse = (xml) => { const errs = []; const d = new DOMParser({ onError: (lvl, msg) => errs.push(lvl + ": " + msg), errorHandler: { warning: (m) => errs.push(m), error: (m) => errs.push(m), fatalError: (m) => errs.push(m) } }).parseFromString(xml, "application/xml"); if (errs.length) throw new Error("Fixture is not well-formed XML: " + errs[0]); return d; };
const run = (xml, lim) => unrollDocument(strictParse(xml), lim);
const order = (xml) => run(xml).order.map(i => i + 1);
const rejects = (xml, re) => assert.throws(() => run(xml), (e) => e instanceof UnsupportedError && re.test(e.message));
const outXml = (r) => new XMLSerializer().serializeToString(r.doc);
const measures = (doc, p = 0) => Array.from(doc.getElementsByTagName("part")[p].getElementsByTagName("measure"));

await t("REG-01 nested repeats rejected", () => rejects(score([{ pre: FWD }, { pre: FWD }, { post: BWD() }, { post: BWD() }]), /nested/));
await t("REG-02 endings then a new section without forward repeat", () => assert.deepEqual(order(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD() }, { pre: ES("2"), post: EE("2", "discontinue") }, {}, { post: BWD() }, {}])), [1, 2, 1, 3, 4, 5, 4, 5, 6]));
await t("REG-03 combined ending numbers ok, malformed rejected", () => { assert.deepEqual(order(score([{ pre: FWD }, { pre: ES("1, 2"), post: EE("1, 2") + BWD(' times="3"') }, { pre: ES("3"), post: EE("3", "discontinue") }])), [1, 2, 1, 2, 1, 3]); rejects(score([{ pre: FWD }, { pre: ES("1a"), post: EE("1a") + BWD() }]), /ending number/); });
await t("REG-04 unclosed / stop-without-start / overlapping endings rejected", () => { rejects(score([{ pre: FWD }, { pre: ES("1"), post: BWD() }, {}]), /not closed/); rejects(score([{}, { post: EE("1") }]), /stops without a start/); rejects(score([{ pre: ES("1") }, { pre: ES("2"), post: EE("2") }]), /starts before/); });
await t("REG-05 repeat barline positions", () => { rejects(score([{ pre: '<barline location="right"><repeat direction="forward"/></barline>' }, { post: BWD() }]), /left barline|measure edge/); rejects(score([{ pre: FWD }, { post: '<barline location="middle"><repeat direction="backward"/></barline>' }]), /right barline|measure edge/); });
await t("REG-06 repeat counts", () => { assert.deepEqual(order(score([{ pre: FWD }, { post: BWD(' times="1"') }, {}])), [1, 2, 3]); assert.deepEqual(order(score([{ pre: FWD }, { post: BWD(' times="3"') }])), [1, 2, 1, 2, 1, 2]); rejects(score([{ pre: FWD }, { post: BWD(' times="2x"') }]), /repeat count/); rejects(score([{ pre: FWD }, { post: BWD(' times="99"') }]), /repeat count/); });
await t("REG-07 segno ids matched / mismatched", () => { assert.deepEqual(order(score([{}, { pre: SEGNO("a") }, { post: DIR("D.S.", 'dalsegno="a"') }])), [1, 2, 3, 2, 3]); rejects(score([{}, { pre: SEGNO("a") }, { post: DIR("D.S.", 'dalsegno="b"') }]), /No segno sign/); });
await t("REG-08 coda ids matched / mismatched", () => { assert.deepEqual(order(score([{ post: DIR("To Coda", 'tocoda="x"') }, { post: DIR("D.C. al Coda", 'dacapo="yes"') }, { pre: CODA("x") }])), [1, 2, 1, 3]); rejects(score([{ post: DIR("To Coda", 'tocoda="x"') }, { post: DIR("D.C. al Coda", 'dacapo="yes"') }, { pre: CODA("y") }]), /No coda sign/); });
await t("REG-09 multiple segnos with distinct ids resolve; duplicate ids rejected", () => { assert.deepEqual(order(score([{ pre: SEGNO("a") }, { pre: SEGNO("b") }, { post: DIR("D.S.", 'dalsegno="b"') }])), [1, 2, 3, 2, 3]); rejects(score([{ pre: SEGNO("a") }, { pre: SEGNO("a") }, { post: DIR("D.S.", 'dalsegno="a"') }]), /share the id/); });
await t("REG-10 time-only, after-jump, forward-repeat rejected", () => { rejects(score([{ pre: FWD }, { post: '<barline location="right"><repeat direction="backward" after-jump="yes"/></barline>' }]), /after-jump/); rejects(score([{}, { post: '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes" time-only="1"/></direction>' }]), /time-only/); rejects(score([{ pre: '<sound forward-repeat="yes"/>' }]), /forward-repeat/); });
await t("REG-11 mid-measure Fine and Fine with duration rejected", () => { rejects(score([{ body: note(0, 2, "half") + DIR("Fine", 'fine="yes"') + note(1, 2, "half") }, { post: DIR("D.C. al Fine", 'dacapo="yes"') }]), /middle of a measure/); rejects(score([{ post: DIR("Fine", 'fine="2"') }, { post: DIR("D.C. al Fine", 'dacapo="yes"') }]), /duration/); });
await t("REG-12 second D.C./D.S. rejected", () => rejects(score([{ post: DIR("D.C.", 'dacapo="yes"') }, { post: DIR("D.C.", 'dacapo="yes"') }]), /More than one/));
await t("REG-13 missing segno / coda / text-only jump rejected", () => { rejects(score([{}, { post: DIR("D.S.", 'dalsegno="s1"') }]), /No segno/); rejects(score([{ post: DIR("To Coda", 'tocoda="c1"') }, { post: DIR("D.C.", 'dacapo="yes"') }]), /No coda/); rejects(score([{}, { post: '<direction><direction-type><words>D.C. al Fine</words></direction-type></direction>' }]), /without playback markings/); });
await t("REG-14 traversal cap → rejection, no output", () => assert.throws(() => run(score([{ pre: FWD }, { post: BWD(' times="16"') }]), { ...LIMITS, maxSteps: 10 }), /does not terminate/));
await t("REG-15 D.C. with endings: convention + warning", () => { const r = run(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD() }, { pre: ES("2"), post: EE("2", "discontinue") }, { post: DIR("D.C.", 'dacapo="yes"') }])); assert.deepEqual(r.order.map(i => i + 1), [1, 2, 1, 3, 4, 1, 3, 4]); assert.ok(r.warnings.some(w => /last numbered ending/.test(w))); });
await t("REG-16 key/time/clef/divisions restored across a backward jump", () => {
  const xml = score([{}, { pre: SEGNO("s") }, { attrs: '<attributes><divisions>2</divisions><key><fifths>2</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>', body: note(2, 6, "half") }, { body: note(3, 6, "half"), post: DIR("D.S.", 'dalsegno="s"') }]);
  const r = run(xml); assert.deepEqual(r.order.map(i => i + 1), [1, 2, 3, 4, 2, 3, 4]);
  const m5 = measures(r.doc)[4]; const at = m5.getElementsByTagName("attributes")[0];
  assert.ok(at, "attributes inserted"); assert.equal(at.getElementsByTagName("divisions")[0].textContent, "1"); assert.equal(at.getElementsByTagName("fifths")[0].textContent, "0"); assert.equal(at.getElementsByTagName("beats")[0].textContent, "4"); assert.equal(at.getElementsByTagName("sign")[0].textContent, "G");
});
await t("REG-16b forward jump to coda restores state", () => { const xml = score([{ post: DIR("To Coda", 'tocoda="c"') }, { attrs: '<attributes><key><fifths>3</fifths></key></attributes>', post: DIR("D.C. al Coda", 'dacapo="yes"') }, { pre: CODA("c") }]); const r = run(xml); assert.deepEqual(r.order.map(i => i + 1), [1, 2, 1, 3]); const m2 = measures(r.doc)[2]; assert.equal(m2.getElementsByTagName("fifths")[0]?.textContent, "0"); const m3 = measures(r.doc)[3]; assert.equal(m3.getElementsByTagName("fifths")[0]?.textContent, "3"); });
await t("REG-17 pickup kept implicit, also when repeated", () => { const xml = score([{ num: "0", implicit: true, body: note(0, 1, "quarter") }, { post: DIR("D.C.", 'dacapo="yes"') }]); const r = run(xml); const ms = measures(r.doc); assert.equal(ms[0].getAttribute("implicit"), "yes"); assert.equal(ms[2].getAttribute("implicit"), "yes"); assert.equal(ms[1].getAttribute("implicit"), ""); });
await t("REG-18 multiple parts with distinct notes", () => { const r = run(score([{ pre: FWD }, { post: BWD() }, {}], 2)); const p2 = measures(r.doc, 1).map(m => m.getElementsByTagName("step")[0].textContent); assert.deepEqual(p2, ["D", "E", "D", "E", "F"].map((_, i) => STEPS[[10, 11, 10, 11, 12][i] % 7])); });
await t("REG-19 conflicting multipart structures / measure numbers rejected", () => { const a = score([{ pre: FWD }, { post: BWD() }], 2).replace(/(<part id="P2">.*?)<barline location="right"><repeat direction="backward"\/><\/barline>/, "$1"); rejects(a, /differently/); const b = score([{}, {}], 2).replace(/(<part id="P2"><measure number=")1/, "$19"); rejects(b, /numbered/); });
await t("REG-20 tempo/dynamics in the same direction are kept", () => { const xml = score([{ post: '<direction><direction-type><words>D.C.</words></direction-type><direction-type><dynamics><f/></dynamics></direction-type><sound dacapo="yes" tempo="90" dynamics="100"/></direction>' }, {}]); const r = run(xml); const x = outXml(r); assert.match(x, /<dynamics><f\/><\/dynamics>/); assert.match(x, /tempo="90"/); assert.doesNotMatch(x, /dacapo/); assert.doesNotMatch(x, />D\.C\.</); });
await t("REG-21 unrelated words are not removed", () => { const xml = score([{ post: '<direction><direction-type><words>Fine tuning: dolce</words></direction-type></direction>' }, {}]); const x = outXml(run(xml)); assert.match(x, /Fine tuning: dolce/); });
await t("REG-22 repeated measure with element ids rejected", () => rejects(score([{ pre: FWD, body: '<note id="n1"><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>' }, { post: BWD() }]), /element ids/));
await t("REG-22b tie crossing a repeat boundary rejected", () => rejects(score([{ pre: FWD }, { post: BWD(), body: '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><type>whole</type><notations><tied type="start"/></notations></note>' }, {}]), /crosses the repeat or jump/));

// ---- ZIP / encoding ----
const enc = new TextEncoder();
function zip(files, { method = 8, tweak } = {}) {
  // minimal zip writer (stored only, method field may be forced for tests)
  const parts = [], cd = []; let off = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name), data = typeof text === "string" ? enc.encode(text) : text, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, 0, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, 0, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true); ch.setUint32(42, off, true);
    if (tweak) tweak({ lh, ch, name });
    parts.push(new Uint8Array(lh.buffer), nb, data); cd.push(new Uint8Array(ch.buffer), nb); off += 30 + nb.length + data.length;
  }
  const cdSize = cd.reduce((s, b) => s + b.length, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = [...parts, ...cd, new Uint8Array(e.buffer)]; const total = all.reduce((s, b) => s + b.length, 0); const out = new Uint8Array(total); let o = 0; for (const b of all) { out.set(b, o); o += b.length; }
  return out.buffer;
}
const SC = score([{ pre: FWD }, { post: BWD() }]);
const CONT = (p) => `<?xml version="1.0"?><container><rootfiles><rootfile full-path="${p}" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`;
const px = { parseXml: (x) => parse(x) };
await t("REG-23 invalid UTF-8 rejected", async () => { await assert.rejects(readMxl(zip([["s.musicxml", new Uint8Array([0x3c, 0xff, 0xfe, 0x3e])]]), px), /not valid UTF-8/); });
await t("REG-24 truncated / bad offsets rejected", async () => { const z = new Uint8Array(zip([["s.musicxml", SC]])); await assert.rejects(readMxl(z.slice(0, z.length - 30).buffer, px), MxlError); await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch }) => ch.setUint32(42, 999999, true) }), px), /outside the file/); });
await t("REG-25 encrypted / flag disagreement / unsupported method rejected", async () => { await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch, lh }) => { ch.setUint16(8, 1, true); lh.setUint16(6, 1, true); } }), px), /Encrypted/); await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch }) => ch.setUint16(8, 1, true) }), px), /Encrypted|disagree/); await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch, lh }) => { ch.setUint16(10, 12, true); lh.setUint16(8, 12, true); } }), px), /compression method 12/); });
await t("REG-26 wrong sizes / CRC rejected", async () => { await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch }) => ch.setUint32(16, 1234, true) }), px), /checksum/); await assert.rejects(readMxl(zip([["s.musicxml", SC]], { tweak: ({ ch }) => ch.setUint32(24, 5, true) }), px), /size mismatch/); });
await t("REG-27 decompression cap enforced during inflate", async () => {
  const big = "<a>" + "x".repeat(200000) + "</a>"; const raw = enc.encode(big);
  const comp = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const z = zip([["s.musicxml", comp]], { tweak: ({ lh, ch }) => { for (const h of [lh, ch]) { h.setUint16(h === lh ? 8 : 10, 8, true); } ch.setUint32(16, crc32(raw), true); ch.setUint32(24, 100, true); lh.setUint32(22, 100, true); } });
  await assert.rejects(readMxl(z, { ...px, maxUnzipped: 1000 }), /too large/);
});
await t("REG-28 container variants, missing rootfile, duplicate paths", async () => { assert.equal(await readMxl(zip([["META-INF/container.xml", CONT("a/b.musicxml")], ["a/b.musicxml", SC]]), px), SC); await assert.rejects(readMxl(zip([["META-INF/container.xml", CONT("nope.xml")], ["a.musicxml", SC]]), px), /not in the archive/); await assert.rejects(readMxl(zip([["a.musicxml", SC], ["a.musicxml", SC]]), px), /twice/); await assert.rejects(readMxl(zip([["a.musicxml", SC], ["b.musicxml", SC]]), px), /several XML files/); });
await t("REG-29 projected output budget enforced", () => assert.throws(() => run(score([{ pre: FWD }, { post: BWD(' times="16"') }]), { ...LIMITS, maxOutNodes: 50 }), /too large/));
await t("REG-31 measure 0 and non-sequential labels reported by original number", () => { const r = run(score([{ num: "0", implicit: true }, { num: "5", pre: FWD }, { num: "7", post: BWD() }])); assert.deepEqual(r.order.map(i => r.labels[i]), ["0", "5", "7", "5", "7"]); });
await t("REG-32 output re-parses; durations preserved per part", () => { const r = run(score([{ pre: FWD }, { post: BWD() }, {}], 2)); const again = parse(outXml(r)); for (let p = 0; p < 2; p++) { const d = measures(again, p).map(m => Array.from(m.getElementsByTagName("duration")).reduce((s, x) => s + +x.textContent, 0)); assert.deepEqual(d, [4, 4, 4, 4, 4]); } });

// ---- REG-R2-01..23 (GPT review R2) ----
const N = (i, extra = "") => `<note><pitch><step>${STEPS[i % 7]}</step><octave>4</octave></pitch><duration>4</duration>${extra}<type>whole</type></note>`;
await t("REG-R2-01 ending start 1 stop 2", () => rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("2") + BWD() }, { pre: ES("2"), post: EE("2", "discontinue") }]), /started as/));
await t("REG-R2-02 ending numbers vs repeat count", () => { rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD() }, { pre: ES("3"), post: EE("3", "discontinue") }]), /do not match the repeat count/); rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD(' times="3"') }, { pre: ES("2"), post: EE("2", "discontinue") }]), /do not match/); });
await t("REG-R2-03 unmatched forward repeat", () => rejects(score([{ pre: FWD }, {}, {}]), /no matching backward/));
await t("REG-R2-04 duplicate markings in one measure", () => { rejects(score([{ pre: FWD }, { post: BWD() + BWD() }]), /duplicate repeat/); rejects(score([{ post: DIR("D.C.", 'dacapo="yes"') + DIR("D.C.", 'dacapo="yes"') }]), /duplicate "dacapo"/); });
await t("REG-R2-05 nonzero offset", () => { rejects(score([{ post: '<direction><direction-type><words>D.C.</words></direction-type><offset>-2</offset><sound dacapo="yes"/></direction>' }]), /offset/); rejects(score([{ post: '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes" offset="-1"/></direction>' }]), /offset/); });
await t("REG-R2-06 contradictory words and sound", () => { rejects(score([{ post: '<direction><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes" tocoda="c"/></direction>' }]), /several navigation instructions/); rejects(score([{ post: DIR("D.S. al Coda (no repeats)", 'dacapo="yes"') }]), /not a supported form|does not match/); });
await t("REG-R2-07 al Fine without Fine / al Coda without coda", () => { rejects(score([{ post: DIR("To Coda", 'tocoda="c"') }, { post: DIR("D.C. al Coda", 'dacapo="yes"') }]), /No coda sign/); rejects(score([{}, { post: DIR("D.C. al Fine", 'dacapo="yes"') }]), /no Fine playback marking/); const r = run(score([{}, { post: DIR("D.C.", 'dacapo="yes"') }])); assert.deepEqual(r.order.map(i => i + 1), [1, 2, 1, 2]); });
await t("REG-R2-08 unreachable missing target validated up front", () => rejects(score([{ post: DIR("Fine", 'fine="yes"') }, { post: DIR("To Coda", 'tocoda="zz"') }, { post: DIR("D.C. al Fine", 'dacapo="yes"') }]), /No coda sign with the id "zz"/));
await t("REG-R2-09 unsupported persistent attribute change across repeat", () => rejects(score([{ pre: FWD }, { attrs: '<attributes><staff-details><staff-lines>4</staff-lines></staff-details></attributes>', post: BWD() }]), /staff-details/));
await t("REG-R2-10 global + staff-specific clef mixing rejected", () => rejects(score([{ attrs: '<attributes><clef number="1"><sign>F</sign><line>4</line></clef></attributes>', pre: FWD }, { post: BWD() }]), /both for all staves and for single staves/));
await t("REG-R2-11 coda destination gets its own state", () => { const r = run(score([{ post: DIR("To Coda", 'tocoda="c"') }, { attrs: '<attributes><key><fifths>3</fifths></key></attributes>', post: DIR("D.C. al Coda", 'dacapo="yes"') }, { pre: CODA("c") }])); const ms = measures(r.doc); assert.equal(ms[3].getElementsByTagName("fifths")[0].textContent, "3"); assert.equal(ms[2].getElementsByTagName("fifths")[0].textContent, "0"); });
await t("REG-R2-12 tempo kept when navigation-only direction is removed", () => { const r = run(score([{ post: '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes" tempo="72"/></direction>' }, {}])); const x = outXml(r); assert.match(x, /<sound tempo="72"\/>/); assert.doesNotMatch(x, /dacapo/); });
await t("REG-R2-13 ordinary final and double barlines preserved", () => { const r = run(score([{ post: '<barline location="right"><bar-style>light-light</bar-style></barline>' }, { post: '<barline location="right"><bar-style>light-heavy</bar-style></barline>' }])); const x = outXml(r); assert.match(x, /light-light/); assert.match(x, /light-heavy/); });
await t("REG-R2-14 non-controlling measure rejected", () => rejects(score([{ pre: FWD }, { post: BWD() }]).replace('<measure number="2"', '<measure number="2" non-controlling="yes"'), /non-controlling/));
await t("REG-R2-15 ids in repeated measures rejected", () => rejects(score([{ pre: FWD, body: '<note id="a"><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>' }, { post: BWD(), body: '<note id="a-r2"><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>' }]), /element ids/));
await t("REG-R2-16 slur opened two measures before boundary", () => rejects(score([{ pre: FWD, body: N(0).replace("<type>whole</type>", '<type>whole</type><notations><slur type="start" number="1"/></notations>') }, {}, { post: BWD() }, { body: N(3).replace("<type>whole</type>", '<type>whole</type><notations><slur type="stop" number="1"/></notations>') }]), /crosses the repeat or jump/));
await t("REG-R2-17 jump lands inside a spanner", () => rejects(score([{ body: N(0).replace("<type>whole</type>", "<type>whole</type><notations><slur type=\"start\" number=\"1\"/></notations>") }, { pre: SEGNO("s"), body: N(1).replace("<type>whole</type>", "<type>whole</type><notations><slur type=\"stop\" number=\"1\"/></notations>") }, { post: DIR("D.S.", 'dalsegno="s"') }]), /crosses the repeat or jump/));
await t("REG-R2-18 playback tie across boundary", () => rejects(score([{ pre: FWD }, { post: BWD(), body: '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><type>whole</type></note>' }, { body: '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><type>whole</type></note>' }]), /crosses/));
await t("REG-R2-19 few elements, large text → byte budget", () => assert.throws(() => run(score([{ pre: FWD, post: '<direction><direction-type><words>' + "x".repeat(5000) + '</words></direction-type></direction>' }, { post: BWD(' times="16"') }]), { ...LIMITS, maxOutBytes: 20000 }), /too large/));
await t("REG-R2-20 EOCD comment length mismatch", async () => { const z = new Uint8Array(zip([["s.musicxml", SC]])); const bad = new Uint8Array(z.length + 5); bad.set(z); await assert.rejects(readMxl(bad.buffer, px), /after the archive end/); });
await t("REG-R2-21 local/central name mismatch", async () => { const z = new Uint8Array(zip([["s.musicxml", SC]])); z[30] = "x".charCodeAt(0); await assert.rejects(readMxl(z.buffer, px), /names disagree/); });
await t("REG-R2-22 invalid first rootfile not skipped", async () => { const c = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="cover.png" media-type="image/png"/><rootfile full-path="s.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>'; await assert.rejects(readMxl(zip([["META-INF/container.xml", c], ["s.musicxml", SC]]), px), /not a MusicXML score/); });
await t("REG-R2-23 non-UTF-8 declaration rejected", async () => { await assert.rejects(readMxl(zip([["s.musicxml", SC.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')]]), px), /only UTF-8/); });

// ---- REG-R3-01..13 (GPT review R3) ----
const W = (x) => N(0).replace("<type>whole</type>", "<type>whole</type>" + x);
await t("fixture checker rejects malformed XML (positive control)", () => assert.throws(() => run(score([{ body: "<note></notations>" }])), /not well-formed/));
await t("REG-R3-01 backward repeat inside a non-last ending / missing / on last ending", () => {
  rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") }, { pre: ES("2"), post: EE("2") + BWD() }]), /must end with a backward repeat|must not end/);
  rejects(score([{ pre: FWD }, { pre: ES("1"), post: BWD() }, { post: EE("1") }, { pre: ES("2"), post: EE("2", "discontinue") }]), /inside a numbered ending/);
});
await t("REG-R3-02 D.C. and D.S. in separate sounds of one measure", () => rejects(score([{ pre: SEGNO("s") }, { post: DIR("D.C.", 'dacapo="yes"') + DIR("D.S.", 'dalsegno="s"') }]), /several navigation instructions/));
await t("REG-R3-03 nonzero <offset> child of sound", () => rejects(score([{}, { post: '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes"><offset>-1</offset></sound></direction>' }]), /offset/));
await t("REG-R3-04 D.S. text with dacapo", () => rejects(score([{ pre: SEGNO("s") }, { post: DIR("D.S.", 'dacapo="yes"') }]), /does not match/));
await t("REG-R3-05 Fine / To Coda not reachable after the jump", () => {
  rejects(score([{ post: DIR("Fine", 'fine="yes"') }, { pre: SEGNO("s") }, { post: DIR("D.S. al Fine", 'dalsegno="s"') }]), /never reaches it/);
  rejects(score([{ post: DIR("To Coda", 'tocoda="c"') }, { pre: SEGNO("s") }, { post: DIR("D.S. al Coda", 'dalsegno="s"') }, { pre: CODA("c") }]), /never reaches it/);
});
await t("REG-R3-06 unsupported attribute after notes in measure 1", () => rejects(score([{ pre: FWD, body: N(0) + '<attributes><staff-details><staff-lines>4</staff-lines></staff-details></attributes>' }, { post: BWD() }]), /staff-details/));
await t("REG-R3-07 global + staff-specific transpose", () => rejects(score([{ attrs: '<attributes><transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>', pre: FWD }, { attrs: '<attributes><transpose number="1"><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose></attributes>', post: BWD() }]), /transpose/));
await t("REG-R3-08 repeated measure with its own id", () => rejects(score([{ pre: FWD }, { post: BWD() }]).replace('<measure number="1">', '<measure number="1" id="m1">'), /element ids/));
await t("REG-R3-09 restored attributes carry no duplicated ids", () => { const xml = score([{ post: DIR("To Coda", 'tocoda="c"') }, { attrs: '<attributes><key id="k3"><fifths>3</fifths></key></attributes>', post: DIR("D.C. al Coda", 'dacapo="yes"') }, { pre: CODA("c") }]); const x = outXml(run(xml)); assert.equal((x.match(/id="k3"/g) || []).length, 1); });
await t("REG-R3-10 cross-measure tuplet at a repeat boundary", () => rejects(score([{ pre: FWD }, { post: BWD(), body: W('<notations><tuplet type="start" number="1"/></notations>') }, { body: W('<notations><tuplet type="stop" number="1"/></notations>') }]), /crosses the repeat or jump/));
await t("REG-R3-11 repeated comment / CDATA / multibyte text counted in the byte budget", () => {
  const big = (x) => score([{ pre: FWD + x }, { post: BWD(' times="16"') }]);
  assert.throws(() => run(big("<!--" + "c".repeat(4000) + "-->"), { ...LIMITS, maxOutBytes: 40000 }), /too large/);
  assert.throws(() => run(big('<direction><direction-type><words><![CDATA[' + "d".repeat(4000) + ']]></words></direction-type></direction>'), { ...LIMITS, maxOutBytes: 40000 }), /too large/);
  assert.throws(() => run(big('<direction><direction-type><words>' + "음".repeat(1500) + '</words></direction-type></direction>'), { ...LIMITS, maxOutBytes: 40000 }), /too large/);
  assert.throws(() => run(big('<direction><direction-type><words>' + "&amp;".repeat(1000) + '</words></direction-type></direction>'), { ...LIMITS, maxOutBytes: 40000 }), /too large/);
  run(big(""), { ...LIMITS, maxOutBytes: 40000 });
});
await t("REG-R3-12 first rootfile with application/not-musicxml", async () => { const c = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="s.musicxml" media-type="application/not-musicxml"/></rootfiles></container>'; await assert.rejects(readMxl(zip([["META-INF/container.xml", c], ["s.musicxml", SC]]), px), /not a MusicXML score/); });
await t("REG-R3-13 corrected long-span slur fixtures: crossing rejected, fully inside a repeat accepted", () => {
  rejects(score([{ pre: FWD, body: W('<notations><slur type="start" number="1"/></notations>') }, {}, { post: BWD() }, { body: W('<notations><slur type="stop" number="1"/></notations>') }]), /crosses the repeat or jump/);
  assert.deepEqual(order(score([{ pre: FWD, body: W('<notations><slur type="start" number="1"/></notations>') }, {}, { post: BWD(), body: W('<notations><slur type="stop" number="1"/></notations>') }, {}])), [1, 2, 3, 1, 2, 3, 4]);
});
await t("REG-R2-21b overlapping entry data rejected", async () => {
  const z = new Uint8Array(zip([["a.musicxml", SC], ["b.musicxml", SC]])); const v = new DataView(z.buffer);
  const e = z.length - 22, cdOff = v.getUint32(e + 16, true); const n1 = v.getUint16(cdOff + 28, true) + v.getUint16(cdOff + 30, true) + v.getUint16(cdOff + 32, true);
  v.setUint32(cdOff + 46 + n1 + 42, 0, true);
  await assert.rejects(readMxl(z.buffer, px), /overlap|disagree/);
});

// ---- REG-R4-01..05 (GPT review R4) ----
await t("REG-R4-01 endings 1,2,3 with two backward repeats rejected", () => rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD(' times="3"') }, { pre: ES("2"), post: EE("2") + BWD(' times="3"') }, { pre: ES("3"), post: EE("3", "discontinue") }]), /more than one backward repeat/));
await t("REG-R4-02 sign with unrelated playback attribute", () => {
  rejects(score([{ pre: '<direction><direction-type><segno/></direction-type><sound segno="s" dacapo="yes"/></direction>' }, { post: DIR("D.S.", 'dalsegno="s"') }]), /several navigation|unrelated/);
  rejects(score([{ pre: SEGNO("s") }, { post: DIR("D.S.", 'dalsegno="s"') + '<direction><direction-type><coda/></direction-type><sound dacapo="yes"/></direction>' }]), /unrelated|several|does not match/);
  rejects(score([{ pre: '<direction><direction-type><segno/></direction-type><sound segno="s"/><sound fine="yes"/></direction>' }, { post: DIR("D.S.", 'dalsegno="s"') }]), /unrelated|middle/);
});
await t("REG-R4-03 D.C. never reached / on a repeat end", () => {
  rejects(score([{ pre: FWD }, { pre: ES("1"), post: EE("1") + BWD() + DIR("D.C. al Fine", 'dacapo="yes"') }, { pre: ES("2"), post: EE("2", "discontinue") + DIR("Fine", 'fine="yes"') }]), /also ends a repeat|never reached/);
});
await t("REG-R4-04 sostenuto / resume pedal across a boundary; unknown pedal type", () => {
  rejects(score([{ pre: FWD }, { post: BWD(), body: N(0) + '<direction><direction-type><pedal type="sostenuto"/></direction-type></direction>' }, { body: N(1) + '<direction><direction-type><pedal type="stop"/></direction-type></direction>' }]), /crosses/);
  rejects(score([{ pre: FWD }, { post: BWD(), body: N(0) + '<direction><direction-type><pedal type="resume"/></direction-type></direction>' }, { body: N(1) + '<direction><direction-type><pedal type="stop"/></direction-type></direction>' }]), /crosses/);
  rejects(score([{ pre: FWD }, { post: BWD(), body: N(0) + '<direction><direction-type><pedal type="weird"/></direction-type></direction>' }]), /Unsupported pedal type/);
});
await t("REG-R4-05 restored attributes count toward the byte budget", () => {
  // measure 1 carries a large attributes block; measures 2–3 repeat 16 times → 15 jumps × restored attributes
  const xml = score([{ attrs: '<attributes><!--' + "a".repeat(20000) + '--></attributes>' }, { pre: FWD }, { post: BWD(' times="16"') }]);
  run(xml, { ...LIMITS, maxOutBytes: 10_000_000 });
  assert.throws(() => run(xml, { ...LIMITS, maxOutBytes: 150000 }), /too large/);
});
console.log(`REGRESSION OK (${n} tests)`);
