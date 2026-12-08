// unroll core v0.4 — expands a SUPPORTED subset of MusicXML (score-partwise) navigation into written-out measures.
// Principle: supported scores → complete, correct output; unsupported or ambiguous structures → UnsupportedError, no output.
export const VERSION = "0.4.0";
export const LIMITS = { maxSteps: 20000, maxOutMeasures: 5000, maxOutNodes: 2_000_000, maxOutBytes: 50 * 1024 * 1024 };

export class UnsupportedError extends Error { constructor(msg) { super(msg); this.name = "UnsupportedError"; } }
const fail = (msg) => { throw new UnsupportedError(msg); };

const kids = (el, name) => Array.from(el.childNodes || []).filter(n => n.nodeType === 1 && (!name || n.nodeName === name));
const all = (el, name) => Array.from(el.getElementsByTagName(name));
const MUSIC = new Set(["note", "backup", "forward"]);
const JUMP_ATTRS = ["segno", "coda", "fine", "dacapo", "dalsegno", "tocoda"];
const UNSUPPORTED_SOUND = ["time-only", "forward-repeat"];
const INT = /^\s*[1-9]\d*\s*$/;
const ENDING_NUMS = /^\s*[1-9]\d*(\s*,\s*[1-9]\d*)*\s*$/;
export const JUMP_TEXT = /^\s*(D\.?\s?C\.?|D\.?\s?S\.?|Da\s+Capo|Dal\s+Segno)(\s+al\s+(Fine|Coda))?\s*\.?\s*$|^\s*(Fine|To\s+Coda|Coda)\s*\.?\s*$/i;
// broader "looks like navigation" text: anything starting with these tokens (variants like "D.S. al Coda (no repeats)")
export const JUMP_LIKE = /^\s*(D\.?\s?C\b|D\.?\s?S\b|D\.\s?[CS]\.|Da\s+Capo|Dal\s+Segno|To\s+Coda)/i;

// which playback attribute a piece of navigation text stands for (null = not navigation text)
function wordKind(w) {
  const x = (w || "").trim();
  if (/^(D\.?\s?C\b|D\.\s?C\.|Da\s+Capo)/i.test(x)) return "dacapo";
  if (/^(D\.?\s?S\b|D\.\s?S\.|Dal\s+Segno)/i.test(x)) return "dalsegno";
  if (/^To\s+Coda\b/i.test(x)) return "tocoda";
  if (/^Fine\s*\.?$/i.test(x)) return "fine";
  if (/^Coda\s*\.?$/i.test(x)) return "coda";
  return null;
}

// Position of an element among the measure's musical children: "start" (before any note/backup/forward), "end" (after all), or "middle".
function positionIn(measure, el) {
  let top = el; while (top.parentNode && top.parentNode !== measure) top = top.parentNode;
  const ch = kids(measure); const idx = ch.indexOf(top);
  const before = ch.slice(0, idx).some(c => MUSIC.has(c.nodeName));
  const after = ch.slice(idx + 1).some(c => MUSIC.has(c.nodeName));
  return !before ? "start" : !after ? "end" : "middle";
}

export function measureInfo(m, label) {
  const info = { forward: false, backward: false, times: 2, endingStart: null, endingStop: false, segno: null, coda: null, fine: false, dacapo: false, dalsegno: null, tocoda: null };
  let fwdN = 0, bwdN = 0, esN = 0, eeN = 0;
  if (m.getAttribute("non-controlling") === "yes") fail(`Measure ${label}: non-controlling measures are not supported.`);
  for (const bl of kids(m, "barline")) {
    const loc = bl.getAttribute("location") || "right";
    const navBar = kids(bl, "repeat").length || kids(bl, "ending").length;
    if (navBar) { const pos = positionIn(m, bl); if ((loc === "left" && pos !== "start") || (loc === "right" && pos !== "end") || loc === "middle") fail(`Measure ${label}: a repeat or ending barline is not at the measure edge it claims.`); }
    if (kids(bl, "segno").length || kids(bl, "coda").length) fail(`Measure ${label}: segno/coda on a barline is not supported.`);
    for (const r of kids(bl, "repeat")) {
      const dir = r.getAttribute("direction");
      if (r.hasAttribute("after-jump")) fail(`Measure ${label}: repeat "after-jump" is not supported.`);
      if (r.getAttribute("winged") && r.getAttribute("winged") !== "none") { /* visual only */ }
      if (dir === "forward") { if (loc !== "left") fail(`Measure ${label}: forward repeat must be on the left barline.`); info.forward = true; fwdN++; }
      else if (dir === "backward") {
        if (loc !== "right") fail(`Measure ${label}: backward repeat must be on the right barline.`);
        info.backward = true; bwdN++;
        const t = r.getAttribute("times");
        if (r.hasAttribute("times")) { if (!INT.test(t) || +t < 1 || +t > 16) fail(`Measure ${label}: repeat count "${t}" is not supported (1–16).`); info.times = +t; }
      } else fail(`Measure ${label}: unknown repeat direction.`);
    }
    for (const e of kids(bl, "ending")) {
      const type = e.getAttribute("type"), num = e.getAttribute("number") || "";
      if (type === "start") {
        if (loc !== "left") fail(`Measure ${label}: an ending must start on the left barline.`);
        if (!ENDING_NUMS.test(num)) fail(`Measure ${label}: ending number "${num}" is not supported.`);
        info.endingStart = num.split(",").map(x => +x.trim()); esN++;
      } else if (type === "stop" || type === "discontinue") {
        if (loc !== "right") fail(`Measure ${label}: an ending must end on the right barline.`);
        if (!ENDING_NUMS.test(num)) fail(`Measure ${label}: ending number "${num}" is not supported.`);
        info.endingStop = true; info.endingStopNums = num.split(",").map(x => +x.trim()); eeN++;
      } else fail(`Measure ${label}: unknown ending type.`);
    }
  }
  if (fwdN > 1 || bwdN > 1 || esN > 1 || eeN > 1) fail(`Measure ${label}: duplicate repeat or ending markings.`);
  for (const s of all(m, "sound")) {
    for (const a of UNSUPPORTED_SOUND) if (s.hasAttribute(a)) fail(`Measure ${label}: sound "${a}" is not supported.`);
    const has = (a) => s.hasAttribute(a) && s.getAttribute(a) !== "";
    if (!JUMP_ATTRS.some(has)) continue;
    if (JUMP_ATTRS.filter(has).length > 1) fail(`Measure ${label}: one sound element carries several navigation instructions.`);
    const par = s.parentNode && s.parentNode.nodeName === "direction" ? s.parentNode : null;
    if ((s.hasAttribute("offset") && s.getAttribute("offset") !== "0") || [...(par ? kids(par, "offset") : []), ...kids(s, "offset")].some(o => (o.textContent || "").trim() !== "0")) fail(`Measure ${label}: navigation with an offset is not supported.`);
    const pos = positionIn(m, s);
    if (has("segno")) { if (pos !== "start") fail(`Measure ${label}: a segno must be at the start of the measure.`); if (info.segno) fail(`Measure ${label}: more than one segno.`); info.segno = s.getAttribute("segno"); }
    if (has("coda")) { if (pos !== "start") fail(`Measure ${label}: a coda sign must be at the start of the measure.`); if (info.coda) fail(`Measure ${label}: more than one coda.`); info.coda = s.getAttribute("coda"); }
    for (const a of ["fine", "dacapo", "dalsegno", "tocoda"]) if (has(a) && pos !== "end") fail(`Measure ${label}: "${a}" in the middle of a measure is not supported.`);
    const dup = (k) => fail(`Measure ${label}: duplicate "${k}" instructions.`);
    if (has("fine")) { if (s.getAttribute("fine") !== "yes") fail(`Measure ${label}: Fine with a duration value is not supported.`); if (info.fine) dup("fine"); info.fine = true; }
    if (has("dacapo")) { if (s.getAttribute("dacapo") !== "yes") fail(`Measure ${label}: unsupported D.C. value.`); if (info.dacapo) dup("dacapo"); info.dacapo = true; }
    if (has("dalsegno")) { if (info.dalsegno) dup("dalsegno"); info.dalsegno = s.getAttribute("dalsegno"); }
    if (has("tocoda")) { if (info.tocoda) dup("tocoda"); info.tocoda = s.getAttribute("tocoda"); }
  }
  if ([info.fine, info.dacapo, !!info.dalsegno, !!info.tocoda].filter(Boolean).length > 1) fail(`Measure ${label}: several navigation instructions (Fine, D.C., D.S., To Coda) in one measure are not supported.`);
  // jump text without playback markings → reject (we would otherwise ignore an instruction the score shows)
  for (const d of kids(m, "direction")) {
    const words = all(d, "words").map(w => w.textContent || "");
    const signs = all(d, "segno").length + all(d, "coda").length;
    const hasSound = all(d, "sound").some(s => JUMP_ATTRS.some(a => s.getAttribute(a)));
    if ((words.some(w => JUMP_TEXT.test(w) || JUMP_LIKE.test(w)) || signs) && !hasSound) fail(`Measure ${label}: navigation text or sign without playback markings ("${words.join(" ").trim() || "sign"}") is not supported.`);
    if (hasSound) {
      const kinds = new Set(all(d, "sound").flatMap(s => JUMP_ATTRS.filter(a => s.getAttribute(a))));
      for (const w of words) {
        const k = wordKind(w);
        if (k && !kinds.has(k)) fail(`Measure ${label}: the text "${w.trim()}" does not match its playback marking.`);
      }
      if (all(d, "segno").length && [...kinds].some(k => k !== "segno")) fail(`Measure ${label}: a segno sign carries an unrelated playback instruction.`);
      if (all(d, "coda").length && [...kinds].some(k => k !== "coda")) fail(`Measure ${label}: a coda sign carries an unrelated playback instruction.`);
      if (kinds.has("segno") && all(d, "segno").length === 0) fail(`Measure ${label}: a segno playback marking has no segno sign.`);
      if (kinds.has("coda") && all(d, "coda").length === 0) fail(`Measure ${label}: a coda playback marking has no coda sign.`);
    }
    if (hasSound && words.some(w => /\bal\s+Fine\b/i.test(w))) info.alFine = true;
    if (hasSound && words.some(w => /\bal\s+Coda\b/i.test(w))) info.alCoda = true;
    if (hasSound && words.some(w => JUMP_LIKE.test(w) && !JUMP_TEXT.test(w))) fail(`Measure ${label}: navigation text "${words.join(" ").trim()}" is not a supported form.`);
  }
  return info;
}

// Playing order over measure infos. Throws UnsupportedError for ambiguous structures.
export function playOrder(infos, labels = infos.map((_, i) => String(i + 1)), limits = LIMITS) {
  const n = infos.length, warnings = [];
  // endings: validate pairing, no overlap
  const ending = new Array(n).fill(null);
  let cur = null;
  for (let i = 0; i < n; i++) {
    if (infos[i].endingStart) { if (cur) fail(`Measure ${labels[i]}: an ending starts before the previous one ends.`); cur = infos[i].endingStart; }
    if (infos[i].endingStop && !cur) fail(`Measure ${labels[i]}: an ending stops without a start.`);
    if (infos[i].endingStop && [...cur].sort().join() !== [...infos[i].endingStopNums].sort().join()) fail(`Measure ${labels[i]}: the ending stops with number "${infos[i].endingStopNums}" but started as "${cur}".`);
    if (cur) ending[i] = cur;
    if (infos[i].endingStop) cur = null;
  }
  if (cur) fail("An ending is not closed.");
  // repeat sections: no nesting; each backward pairs with the latest forward after the previous backward (or the start)
  let openFwd = null;
  for (let i = 0; i < n; i++) {
    if (infos[i].forward) { if (openFwd !== null) fail(`Measure ${labels[i]}: nested repeats are not supported.`); openFwd = i; }
    if (infos[i].backward) openFwd = null;
  }
  if (openFwd !== null) fail(`Measure ${labels[openFwd]}: a forward repeat has no matching backward repeat.`);
  // ending groups and the backward repeat each belongs to
  const groupMax = new Array(n).fill(0);
  for (let i = 0; i < n; ) {
    if (!ending[i]) { i++; continue; }
    let j = i, mx = 0;
    while (j < n && ending[j]) { mx = Math.max(mx, ...ending[j]); j++; }
    for (let k = i; k < j; k++) groupMax[k] = mx;
    i = j;
  }
  // each ending group must number exactly the passes of its repeat (1..times)
  for (let i = 0; i < n; ) {
    if (!ending[i]) { i++; continue; }
    let j = i; const nums = new Set(); let bw = -1;
    let bwN = 0;
    while (j < n && ending[j]) { ending[j].forEach(x => nums.add(x)); if (infos[j].backward) { bw = j; bwN++; } j++; }
    if (bwN > 1) fail(`Measure ${labels[i]}: numbered endings with more than one backward repeat are not supported.`);
    if (bw < 0) fail(`Measure ${labels[i]}: numbered endings without a backward repeat are not supported.`);
    const times = infos[bw].times, want = Array.from({ length: times }, (_, k) => k + 1).join();
    if ([...nums].sort((a, b) => a - b).join() !== want) fail(`Measure ${labels[i]}: ending numbers (${[...nums].join(", ")}) do not match the repeat count (${times}).`);
    i = j;
  }
  // each ending: the ones before the last pass must end with the backward repeat; the last pass must not
  for (let i = 0; i < n; i++) {
    if (!infos[i].endingStart) continue;
    let j = i; while (!infos[j].endingStop) j++;
    for (let k = i; k < j; k++) if (infos[k].backward) fail(`Measure ${labels[k]}: a backward repeat inside a numbered ending (not at its end) is not supported.`);
    const last = infos[i].endingStart.includes(groupMax[i]);
    if (!last && !infos[j].backward) fail(`Measure ${labels[j]}: ending ${infos[i].endingStart} must end with a backward repeat.`);
    if (last && infos[j].backward) fail(`Measure ${labels[j]}: the last ending (${infos[i].endingStart}) must not end with a backward repeat.`);
  }
  // segno/coda targets by id
  const segnos = new Map(), codas = new Map();
  infos.forEach((x, i) => { if (x.segno) { if (segnos.has(x.segno)) fail(`Two segnos share the id "${x.segno}".`); segnos.set(x.segno, i); } if (x.coda) { if (codas.has(x.coda)) fail(`Two codas share the id "${x.coda}".`); codas.set(x.coda, i); } });
  for (const x of infos) { if (x.dalsegno && !segnos.has(x.dalsegno)) fail(`No segno sign with the id "${x.dalsegno}" was found.`); if (x.tocoda && !codas.has(x.tocoda)) fail(`No coda sign with the id "${x.tocoda}" was found.`); }
  const jumps = infos.filter(x => x.dacapo || x.dalsegno);
  if (infos.some(x => x.alFine) && !infos.some(x => x.fine)) fail('"al Fine" is written but the score has no Fine playback marking.');
  if (infos.some(x => x.alCoda) && !infos.some(x => x.tocoda)) fail('"al Coda" is written but the score has no "To Coda" playback marking.');
  if (!jumps.length && infos.some(x => x.fine)) fail("Fine is marked but no D.C./D.S. leads to it.");
  if (!jumps.length && (segnos.size || codas.size)) fail("A segno or coda sign is present without a D.C./D.S. instruction.");
  if (jumps.length > 1) fail("More than one D.C./D.S. instruction is not supported.");
  for (let k = 0; k < n; k++) if ((infos[k].dacapo || infos[k].dalsegno) && infos[k].backward) fail(`Measure ${labels[k]}: a D.C./D.S. on a measure that also ends a repeat is not supported.`);
  const resolve = (map, id, kind) => { if (map.has(id)) return map.get(id); fail(`No ${kind} sign with the id "${id}" was found.`); };

  const order = [], count = new Map();
  let i = 0, repeatStart = 0, pass = 1, afterJump = false, jumpUsed = false, steps = 0, lastEndingAfterJump = false, fineHit = false, codaHit = false;
  while (i < n) {
    if (++steps > limits.maxSteps) fail("The repeat structure does not terminate within the supported limit.");
    const m = infos[i];
    if (m.forward && !afterJump && repeatStart !== i) { repeatStart = i; pass = 1; }
    if (ending[i]) {
      const take = afterJump ? ending[i].includes(groupMax[i]) : ending[i].includes(pass);
      if (afterJump && take) lastEndingAfterJump = true;
      if (!take) { i++; continue; }
    }
    order.push(i);
    if (order.length > limits.maxOutMeasures) fail(`The written-out score would have more than ${limits.maxOutMeasures} measures.`);
    if (afterJump && m.fine) { fineHit = true; break; }
    if (afterJump && m.tocoda) { codaHit = true; const c = resolve(codas, m.tocoda, "coda"); if (c <= i) fail(`Measure ${labels[i]}: the coda is not after "To Coda".`); i = c; continue; }
    if (m.backward && !afterJump) {
      const c = count.get(i) || 1;
      if (c < m.times) { count.set(i, c + 1); pass = c + 1; i = repeatStart; continue; }
      pass = 1; repeatStart = i + 1;
    }
    if ((m.dacapo || m.dalsegno) && !jumpUsed) {
      jumpUsed = true; afterJump = true;
      if (m.dacapo) { i = 0; continue; }
      i = resolve(segnos, m.dalsegno, "segno"); continue;
    }
    // repeat ended by an ending group without a backward repeat: next section starts after the group
    if (ending[i] && (i + 1 >= n || !ending[i + 1])) { repeatStart = i + 1; pass = 1; }
    i++;
  }
  if (jumps.length && !jumpUsed) fail("The D.C./D.S. instruction is never reached in playback.");
  if (jumpUsed && (infos.some(x => x.fine) || infos.some(x => x.alFine)) && !fineHit) fail("Fine is marked but the playback after the D.C./D.S. never reaches it.");
  if (jumpUsed && infos.some(x => x.tocoda) && !codaHit) fail('"To Coda" is marked but the playback after the D.C./D.S. never reaches it.');
  if (!jumpUsed && infos.some(x => x.tocoda)) fail("\"To Coda\" without a D.C./D.S. instruction is not supported.");
  if (lastEndingAfterJump) warnings.push("After the D.C./D.S. jump, repeats are not taken again and the last numbered ending is used (a common convention, not a universal rule). Check this against the music.");
  return { order, warnings };
}

// ---- output helpers ----
const STATE_TAGS = ["divisions", "key", "time", "clef", "transpose", "staves"];
// structural signature of an element (name, attributes, text, children) — no serializer needed
const ser = (el) => {
  if (!el) return "";
  if (el.nodeType === 3) return (el.nodeValue || "").trim();
  if (el.nodeType !== 1) return "";
  const at = Array.from(el.attributes || []).map(a => a.name + "=" + a.value).sort().join(",");
  return `<${el.nodeName} ${at}>` + Array.from(el.childNodes || []).map(ser).join("") + `</${el.nodeName}>`;
};
const stateKey = (c) => c.nodeName + "#" + (c.getAttribute("number") || "");
function applyAttributes(state, m) { for (const at of kids(m, "attributes")) for (const c of kids(at)) if (STATE_TAGS.includes(c.nodeName)) state.set(stateKey(c), c); }
function stateBefore(measures) { const out = []; const cur = new Map(); for (const m of measures) { out.push(new Map(cur)); applyAttributes(cur, m); } return out; }
function leadingKeys(m) {
  const keys = new Set();
  for (const c of kids(m)) { if (MUSIC.has(c.nodeName)) break; if (c.nodeName === "attributes") for (const a of kids(c)) if (STATE_TAGS.includes(a.nodeName)) keys.add(stateKey(a)); }
  return keys;
}
const ORDER = ["divisions", "key", "time", "staves", "clef", "transpose"];
function restoreAttributes(doc, clone, need) {
  const at = doc.createElement("attributes");
  const entries = [...need.entries()].sort((x, y) => ORDER.indexOf(x[0].split("#")[0]) - ORDER.indexOf(y[0].split("#")[0]));
  for (const [, el] of entries) { const c = el.cloneNode(true); for (const e of [c, ...all(c, "*")]) e.removeAttribute("id"); at.appendChild(c); }
  clone.insertBefore(at, clone.firstChild);
}

function stripNavigation(m) {
  for (const bl of kids(m, "barline")) {
    const nav = kids(bl, "repeat").length || kids(bl, "ending").length;
    for (const r of kids(bl, "repeat")) bl.removeChild(r);
    for (const e of kids(bl, "ending")) bl.removeChild(e);
    if (nav) { for (const st of kids(bl, "bar-style")) if (/^(heavy-light|light-heavy)$/.test((st.textContent || "").trim())) bl.removeChild(st); }
    if (!kids(bl).length) m.removeChild(bl);
  }
  for (const d of kids(m, "direction")) {
    for (const dt of kids(d, "direction-type")) {
      for (const c of kids(dt)) if (c.nodeName === "segno" || c.nodeName === "coda" || (c.nodeName === "words" && JUMP_TEXT.test(c.textContent || ""))) dt.removeChild(c);
      if (!kids(dt).length) d.removeChild(dt);
    }
    const sounds = kids(d, "sound");
    for (const s of sounds) { for (const a of JUMP_ATTRS) s.removeAttribute(a); if (!s.attributes.length && !kids(s).length) d.removeChild(s); }
    if (!kids(d, "direction-type").length) {
      // keep remaining playback data (tempo, dynamics …) as a standalone <sound> at the same place
      for (const s of kids(d, "sound")) m.insertBefore(s, d);
      m.removeChild(d);
    }
  }
  for (const s of kids(m, "sound")) { for (const a of JUMP_ATTRS) s.removeAttribute(a); if (!s.attributes.length && !kids(s).length) m.removeChild(s); }
}

// Spanners open across each measure boundary, tracked through the whole part.
// Conservative: any element (outside barlines) with a start/stop-style type is treated as a spanner; beams by their text.
const OPEN_T = new Set(["start", "crescendo", "diminuendo", "up", "down", "begin", "sostenuto", "resume"]);
const CLOSE_T = new Set(["stop", "end", "discontinue"]);
const PEDAL_T = new Set(["start", "stop", "sostenuto", "change", "continue", "discontinue", "resume"]);
function openAfterEachMeasure(measures) {
  const open = new Map(), out = [];
  for (const m of measures) {
    for (const note of all(m, "*")) {
      if (note.nodeName === "ending" || note.nodeName === "repeat") continue;
      if (note.nodeName === "pedal" && !PEDAL_T.has(note.getAttribute("type"))) fail(`Unsupported pedal type "${note.getAttribute("type")}" in a score with repeats or jumps.`);
      const t = note.nodeName === "beam" ? (note.textContent || "").trim().replace(/^(forward|backward) hook$/, "") : note.getAttribute("type");
      if (!OPEN_T.has(t) && !CLOSE_T.has(t) && t !== "continue") continue;
      let key;
      if (note.nodeName === "tie" || note.nodeName === "tied") {
        const n = note.nodeName === "tied" ? note.parentNode && note.parentNode.parentNode : note.parentNode;
        const p = n && kids(n, "pitch")[0];
        key = note.nodeName + ":" + (p ? kids(p).map(x => x.textContent).join("") : "?") + ":" + ((n && kids(n, "voice")[0]?.textContent) || "1") + ":" + ((n && kids(n, "staff")[0]?.textContent) || "1");
      } else key = note.nodeName + ":" + (note.getAttribute("number") || "1");
      if (OPEN_T.has(t)) open.set(key, (open.get(key) || 0) + 1);
      else if (CLOSE_T.has(t)) { const v = (open.get(key) || 0) - 1; if (v <= 0) open.delete(key); else open.set(key, v); }
      // "continue" leaves it open
    }
    out.push(new Set(open.keys()));
  }
  return out;
}

// Conservative approximate serialized UTF-8 size budget (escaping, comments, CDATA, PIs and whitespace included; doctype not counted).
const utf8 = (str) => { let b = 0; for (const ch of str) { const c = ch.codePointAt(0); b += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return b; };
const ESC = { "&": 5, "<": 4, ">": 4, '"': 6, "'": 6, "\r": 5, "\n": 5, "\t": 5 };
const escBytes = (str) => { let b = 0; for (const ch of str) b += ESC[ch] || utf8(ch); return b; };
function estimateBytes(node) {
  if (!node) return 0;
  switch (node.nodeType) {
    case 1: {
      const name = utf8(node.nodeName);
      let b = 2 * name + 5;
      for (const a of Array.from(node.attributes || [])) b += utf8(a.name) + escBytes(a.value) + 4;
      for (const c of Array.from(node.childNodes || [])) b += estimateBytes(c);
      return b;
    }
    case 3: return escBytes(node.nodeValue || "");
    case 4: return utf8(node.nodeValue || "") + 12;
    case 7: return utf8(node.target || "") + utf8(node.data || "") + 6;
    case 8: return utf8(node.nodeValue || "") + 7;
    default: return 0;
  }
}

export function unrollDocument(doc, limits = LIMITS) {
  const root = doc.documentElement;
  if (!root || root.nodeName !== "score-partwise") throw new UnsupportedError(root && root.nodeName === "score-timewise" ? "score-timewise MusicXML is not supported — export standard (partwise) MusicXML." : "Not a MusicXML score-partwise document.");
  const parts = kids(root, "part");
  if (!parts.length) fail("The score has no parts.");
  const byPart = parts.map(p => kids(p, "measure"));
  const n = byPart[0].length;
  if (!n) fail("The first part has no measures.");
  if (byPart.some(ms => ms.length !== n)) fail("Parts have different numbers of measures.");
  const labels = byPart[0].map((m, i) => m.getAttribute("number") || String(i + 1));
  byPart.forEach((ms, pi) => ms.forEach((m, i) => { if ((m.getAttribute("number") || String(i + 1)) !== labels[i]) fail(`Part ${pi + 1}: measure ${i + 1} is numbered "${m.getAttribute("number")}" but part 1 has "${labels[i]}".`); }));
  const infos = byPart[0].map((m, i) => measureInfo(m, labels[i]));
  const sig = (x) => JSON.stringify(x);
  byPart.slice(1).forEach((ms, pi) => ms.forEach((m, i) => { if (sig(measureInfo(m, labels[i])) !== sig(infos[i])) fail(`Part ${pi + 2} marks repeats or jumps differently from part 1 at measure ${labels[i]}.`); }));
  const { order, warnings } = playOrder(infos, labels, limits);
  const jumpsAt = []; for (let k = 0; k + 1 < order.length; k++) if (order[k + 1] !== order[k] + 1) jumpsAt.push(k);

  // resource budget before cloning (elements and approximate serialized size)
  // everything outside the measures is copied once; each source measure once per occurrence; restored attributes once per jump
  let nodes = 0, bytes = 2048;
  for (const c of Array.from(doc.childNodes || [])) if (c !== root) bytes += estimateBytes(c);
  bytes += 2 * utf8(root.nodeName) + 5 + Array.from(root.attributes || []).reduce((b, a) => b + utf8(a.name) + escBytes(a.value) + 4, 0);
  for (const c of Array.from(root.childNodes || [])) if (c.nodeName !== "part") bytes += estimateBytes(c);
  byPart.forEach((ms, pi) => {
    bytes += estimateBytes(parts[pi]) - ms.reduce((b, m) => b + estimateBytes(m), 0);
    const size = ms.map(estimateBytes), cnt = ms.map(m => all(m, "*").length + 1);
    let attrBytes = 0, attrNodes = 0; for (const m of ms) for (const at of kids(m, "attributes")) { attrBytes += estimateBytes(at); attrNodes += all(at, "*").length + 1; }
    for (const idx of order) { nodes += cnt[idx]; bytes += size[idx] + 64; }
    nodes += jumpsAt.length * attrNodes; bytes += jumpsAt.length * (attrBytes + 64);
  });
  if (nodes > limits.maxOutNodes || bytes > limits.maxOutBytes) fail("The written-out score would be too large to create safely in the browser.");

  if (jumpsAt.length) {
    byPart.forEach((ms, pi) => {
      // attributes other than the restorable set must not change after measure 1
      ms.forEach((m, i) => { for (const at of kids(m, "attributes")) for (const c of kids(at)) if (!STATE_TAGS.includes(c.nodeName) && (i > 0 || positionIn(m, at) !== "start")) fail(`Measure ${labels[i]}: the attribute "${c.nodeName}" changes during the score and cannot be restored across a repeat or jump.`); });
      // staff-numbered and global versions of the same attribute must not be mixed
      const seen = new Map();
      for (const m of ms) for (const at of kids(m, "attributes")) for (const c of kids(at)) if (["key", "time", "clef", "transpose"].includes(c.nodeName)) { const g = c.hasAttribute("number") && c.getAttribute("number") !== ""; const prev = seen.get(c.nodeName); if (prev !== undefined && prev !== g) fail(`Part ${pi + 1}: "${c.nodeName}" is set both for all staves and for single staves; this cannot be restored safely.`); seen.set(c.nodeName, g); }
      // spanners must not cross a jump boundary
      const openAfter = openAfterEachMeasure(ms);
      for (const k of jumpsAt) {
        const a = order[k], b = order[k + 1];
        const leaving = openAfter[a], arriving = b > 0 ? openAfter[b - 1] : new Set();
        if (leaving.size || arriving.size) fail(`A tie, slur, hairpin, pedal or similar line crosses the repeat or jump between measures ${labels[a]} and ${labels[b]}; it cannot be preserved safely.`);
      }
      // element ids cannot be duplicated safely
      for (const idx of new Set(order.filter((x, i) => order.indexOf(x) !== i))) if ([ms[idx], ...all(ms[idx], "*")].some(e => e.hasAttribute("id") && e.getAttribute("id"))) fail(`Measure ${labels[idx]} is repeated and contains element ids, which cannot be duplicated safely.`);
    });
  }

  parts.forEach((p, pi) => {
    const src = byPart[pi];
    const before = stateBefore(src);
    for (const m of src) p.removeChild(m);
    const outState = new Map();
    order.forEach((idx, k) => {
      const c = src[idx].cloneNode(true);
      c.setAttribute("number", String(k + 1));
      if (src[idx].getAttribute("implicit") === "yes") c.setAttribute("implicit", "yes");
      stripNavigation(c);
      if (k > 0 && order[k - 1] + 1 !== idx) {
        // compare what the written-out score currently has with what this measure expects
        const want = before[idx], own = leadingKeys(src[idx]);
        const need = new Map();
        for (const [key, el] of want) { if (own.has(key)) continue; const h = outState.get(key); if (!h || ser(h) !== ser(el)) need.set(key, el); }
        for (const key of outState.keys()) if (!want.has(key) && !own.has(key)) fail(`Measure ${labels[idx]}: an attribute set later in the score has no earlier value to restore after the jump.`);
        if (need.size) restoreAttributes(doc, c, need);
      }
      applyAttributes(outState, c);
      p.appendChild(c);
    });
  });
  return { doc, order, labels, warnings, measuresIn: n, measuresOut: order.length };
}
