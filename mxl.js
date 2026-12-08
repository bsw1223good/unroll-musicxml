// Hardened reader for compressed MusicXML (.mxl = ZIP). Built-in DecompressionStream only; no libraries.
// readMxl(arrayBuffer, { parseXml, maxUnzipped }) → Promise<string>
export const MAX_UNZIPPED = 50 * 1024 * 1024;
export class MxlError extends Error { constructor(m) { super(m); this.name = "MxlError"; } }
const bad = (m) => { throw new MxlError(m); };

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes, crc = 0) { crc = ~crc >>> 0; for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8); return ~crc >>> 0; }

export function listEntries(buf) {
  const size = buf.byteLength, v = new DataView(buf);
  const need = (off, len, what) => { if (off < 0 || len < 0 || off + len > size) bad(`Damaged .mxl file (${what} is outside the file).`); };
  if (size < 22) bad("This .mxl file is not a valid ZIP archive.");
  let eocd = -1;
  for (let i = size - 22; i >= Math.max(0, size - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) bad("This .mxl file is not a valid ZIP archive.");
  const disk = v.getUint16(eocd + 4, true), cdDisk = v.getUint16(eocd + 6, true);
  const countDisk = v.getUint16(eocd + 8, true), count = v.getUint16(eocd + 10, true);
  const cdSize = v.getUint32(eocd + 12, true), cdOff = v.getUint32(eocd + 16, true), commentLen = v.getUint16(eocd + 20, true);
  if (eocd + 22 + commentLen !== size) bad("Damaged .mxl file (unexpected data after the archive end).");
  if (disk !== 0 || cdDisk !== 0 || countDisk !== count) bad("Multi-disk ZIP archives are not supported.");
  if (count === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) bad("ZIP64 archives are not supported.");
  need(cdOff, cdSize, "central directory");
  if (cdOff + cdSize > eocd) bad("Damaged .mxl file (central directory overlaps its end record).");
  const out = [], names = new Set(), dec = new TextDecoder("utf-8", { fatal: true });
  let p = cdOff;
  for (let k = 0; k < count; k++) {
    need(p, 46, "directory entry");
    if (v.getUint32(p, true) !== 0x02014b50) bad("Damaged .mxl file (bad directory entry).");
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const diskStart = v.getUint16(p + 34, true), lho = v.getUint32(p + 42, true);
    need(p + 46, nlen + elen + clen, "directory entry name");
    if (p + 46 + nlen + elen + clen > cdOff + cdSize) bad("Damaged .mxl file (directory entry overruns the directory).");
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || lho === 0xFFFFFFFF) bad("ZIP64 archives are not supported.");
    if (diskStart !== 0) bad("Multi-disk ZIP archives are not supported.");
    let name; try { name = dec.decode(new Uint8Array(buf, p + 46, nlen)); } catch { bad("Damaged .mxl file (invalid file name)."); }
    if (names.has(name)) bad(`The .mxl file contains "${name}" twice.`);
    names.add(name);
    out.push({ name, flags, method, crc, csize, usize, lho });
    p += 46 + nlen + elen + clen;
  }
  if (p !== cdOff + cdSize) bad("Damaged .mxl file (directory size mismatch).");
  // entry data must not overlap each other or the directory
  const sorted = [...out].sort((a, b) => a.lho - b.lho);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    need(e.lho, 30, "entry header");
    const end = e.lho + 30 + v.getUint16(e.lho + 26, true) + v.getUint16(e.lho + 28, true) + e.csize;
    const limit = i + 1 < sorted.length ? sorted[i + 1].lho : cdOff;
    if (end > limit) bad("Damaged .mxl file (entries overlap).");
  }
  return out;
}

async function inflateCapped(data, cap) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks = []; let total = 0;
  for (;;) {
    let r;
    try { r = await reader.read(); } catch { bad("Damaged .mxl file (compressed data is invalid)."); }
    if (r.done) break;
    total += r.value.byteLength;
    if (total > cap) { try { await reader.cancel(); } catch {} bad("The score inside the .mxl file is too large."); }
    chunks.push(r.value);
  }
  const outb = new Uint8Array(total); let o = 0; for (const c of chunks) { outb.set(c, o); o += c.byteLength; }
  return outb;
}

export async function readEntryBytes(buf, e, cap = MAX_UNZIPPED) {
  const size = buf.byteLength, v = new DataView(buf);
  if (e.flags & 1) bad("Encrypted .mxl files are not supported.");
  if (e.usize > cap) bad("The score inside the .mxl file is too large.");
  if (e.lho + 30 > size) bad("Damaged .mxl file (entry header is outside the file).");
  if (v.getUint32(e.lho, true) !== 0x04034b50) bad("Damaged .mxl file (bad entry header).");
  const lflags = v.getUint16(e.lho + 6, true), lmethod = v.getUint16(e.lho + 8, true);
  if ((lflags & 1) !== (e.flags & 1)) bad("Damaged .mxl file (encryption flags disagree).");
  if (lmethod !== e.method) bad("Damaged .mxl file (compression method disagrees).");
  const lnlen = v.getUint16(e.lho + 26, true);
  if (e.lho + 30 + lnlen > size) bad("Damaged .mxl file (entry header is outside the file).");
  let lname; try { lname = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(buf, e.lho + 30, lnlen)); } catch { bad("Damaged .mxl file (invalid file name)."); }
  if (lname !== e.name) bad("Damaged .mxl file (file names disagree).");
  const start = e.lho + 30 + v.getUint16(e.lho + 26, true) + v.getUint16(e.lho + 28, true);
  if (start + e.csize > size) bad("Damaged .mxl file (entry data is outside the file).");
  const data = new Uint8Array(buf, start, e.csize);
  let bytes;
  if (e.method === 0) { if (e.csize !== e.usize) bad("Damaged .mxl file (stored size mismatch)."); bytes = data; }
  else if (e.method === 8) bytes = await inflateCapped(data, cap);
  else bad(`Unsupported compression method ${e.method} in .mxl file.`);
  if (bytes.byteLength !== e.usize) bad("Damaged .mxl file (unpacked size mismatch).");
  if (crc32(bytes) !== e.crc) bad("Damaged .mxl file (checksum mismatch).");
  return bytes;
}

export function decodeUtf8(bytes) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { bad("The score is not valid UTF-8 text. Export it again as MusicXML (UTF-8)."); }
  const decl = text.replace(/^\uFEFF/, "").match(/^<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/);
  if (decl && !/^utf-?8$/i.test(decl[1])) bad(`The score declares the encoding "${decl[1]}"; only UTF-8 is supported. Export it again as MusicXML (UTF-8).`);
  return text;
}

export async function readMxl(buf, { parseXml, maxUnzipped = MAX_UNZIPPED } = {}) {
  const list = listEntries(buf);
  const container = list.find(e => e.name === "META-INF/container.xml");
  let target;
  if (container) {
    const xml = decodeUtf8(await readEntryBytes(buf, container, 1024 * 1024));
    if (!parseXml) bad("No XML parser available.");
    const doc = parseXml(xml);
    if (!doc || doc.getElementsByTagName("parsererror").length) bad("The .mxl container description is not valid XML.");
    const el = (p, name) => Array.from(p.childNodes || []).filter(c => c.nodeType === 1 && c.nodeName === name);
    const top = doc.documentElement;
    const rootfiles = top && top.nodeName === "container" ? el(top, "rootfiles")[0] : null;
    const main = rootfiles ? el(rootfiles, "rootfile")[0] : null;
    if (!main) bad("The .mxl container does not name a score file.");
    const mt = main.getAttribute("media-type");
    if (mt !== null && mt !== "" && mt !== "application/vnd.recordare.musicxml+xml") bad("The first file named in the .mxl container is not a MusicXML score.");
    const path = main.getAttribute("full-path");
    if (!path) bad("The .mxl container does not name a score file.");
    target = list.find(e => e.name === path);
    if (!target) bad(`The .mxl container names "${path}", which is not in the archive.`);
  } else {
    const cands = list.filter(e => !e.name.startsWith("META-INF/") && /\.(musicxml|xml)$/i.test(e.name));
    if (cands.length !== 1) bad(cands.length ? "The .mxl file has several XML files and no container description." : "No MusicXML score found inside the .mxl file.");
    target = cands[0];
  }
  return decodeUtf8(await readEntryBytes(buf, target, maxUnzipped));
}
