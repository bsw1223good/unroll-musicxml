import { count, statsAllowed, setStatsAllowed, onStatsChange } from "./count.js";
import { unrollDocument } from "./core.js";
import { readMxl, decodeUtf8 } from "./mxl.js";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX = 30 * 1024 * 1024;
const parseXml = (x) => new DOMParser().parseFromString(x, "application/xml");
let lastUrl = null, req = 0;
function reset() {
  $("out").hidden = true; $("status").innerHTML = "";
  $("dl").removeAttribute("href");
  if (lastUrl) { URL.revokeObjectURL(lastUrl); lastUrl = null; }
}
$("file").addEventListener("change", async () => {
  const my = ++req;
  reset();
  const f = $("file").files[0];
  if (!f) return;
  $("status").innerHTML = `<div class="empty" role="status">Processing ${esc(f.name)}…</div>`;
  try {
    if (f.size > MAX) throw new Error("File is too large (limit 30 MB).");
    const buf = await f.arrayBuffer();
    const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    const isZip = head.length === 2 && head[0] === 0x50 && head[1] === 0x4b;
    const xml = isZip ? await readMxl(buf, { parseXml }) : decodeUtf8(new Uint8Array(buf));
    if (my !== req) return;
    const doc = parseXml(xml);
    if (doc.getElementsByTagName("parsererror").length) throw new Error("The file is not valid XML.");
    const r = unrollDocument(doc);
    let out = new XMLSerializer().serializeToString(r.doc).replace(/^<\?xml[^>]*\?>\s*/, "");
    out = '<?xml version="1.0" encoding="UTF-8"?>\n' + out;
    if (my !== req) return;
    lastUrl = URL.createObjectURL(new Blob([out], { type: "application/vnd.recordare.musicxml+xml" }));
    $("dl").href = lastUrl;
    $("dl").download = f.name.replace(/\.(mxl|musicxml|xml)$/i, "") + " (unrolled).musicxml";
    const np = r.doc.getElementsByTagName("part").length;
    $("sum").innerHTML = `<div><b>${r.measuresIn}</b>measures in</div><div><b>${r.measuresOut}</b>measures out</div><div><b>${np}</b>${np === 1 ? "part" : "parts"}</div>`;
    const changed = !(r.measuresIn === r.measuresOut && r.order.every((x, i) => x === i));
    const notes = [];
    if (!changed) notes.push({ level: "info", text: "No supported repeats or jumps change the playing order of this score — the output has the same measures in the same order." });
    for (const w of r.warnings) notes.push({ level: "warn", text: "Warning: " + w });
    notes.push({ level: "info", text: "Repeat barlines, numbered endings and navigation markings were removed from the output so it reads straight through, and measures were renumbered from 1. Check the result in your notation program before printing or sharing." });
    $("notes").innerHTML = notes.map(n => `<div class="note ${n.level}">${esc(n.text)}</div>`).join("");
    $("order").textContent = r.order.map(i => r.labels[i]).join(" ");
    $("status").innerHTML = `<div class="empty" role="status">Done: ${esc(f.name)}</div>`; count("unroll", "run-ok");
    $("out").hidden = false;
  } catch (e) {
    if (my !== req) return;
    reset();
    count("unroll", e && e.name === "UnsupportedError" ? "run-unsupported" : "run-error"); $("status").innerHTML = `<div class="error" role="alert">${esc(e && e.name === "UnsupportedError" ? "Not supported: " + e.message : (e && e.message) || String(e))} No file was created.</div>`;
  }
});

const statsBox = document.getElementById("stats");
if (statsBox) {
  statsBox.checked = statsAllowed();
  onStatsChange((v) => { statsBox.checked = v; });
  statsBox.addEventListener("change", () => { setStatsAllowed(statsBox.checked); if (statsBox.checked) count("unroll", "view"); });
}
count("unroll", "view");
