'use strict';
/** Reads the factory's Google Sheet. View only: this file never sends anything to the sheet. */
const zlib = require('zlib');
const { shiftName } = require('./calc');

/** Files inside an .xlsx (a zip), as { name: () => text }. */
function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not an Excel file');
  const out = {}; let p = buf.readUInt32LE(e + 16);
  for (let n = buf.readUInt16LE(e + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
    out[buf.toString('utf8', p + 46, p + 46 + nl)] = () => {
      const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(s, s + size);
      return (method ? zlib.inflateRawSync(raw, { maxOutputLength: 200e6 }) : raw).toString('utf8');
    };
    p += 46 + nl + xl + cl;
  }
  return out;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const un = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[n] ?? m));
const texts = (x) => un([...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

/** { tab name: { row number: { column letter: text } } } */
function readTabs(buf) {
  const z = unzip(buf), tabs = {};
  const shared = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texts(m[1] || '')) : [];
  const rel = {};
  for (const m of z['xl/_rels/workbook.xml.rels']().matchAll(/<Relationship\s[^>]*>/g)) rel[/\sId="([^"]+)"/.exec(m[0])[1]] = /\sTarget="([^"]+)"/.exec(m[0])[1].replace(/^\/?(xl\/)?/, 'xl/');
  for (const m of z['xl/workbook.xml']().matchAll(/<sheet\s[^>]*>/g)) {
    const rows = {};
    for (const c of z[rel[/r:id="([^"]+)"/.exec(m[0])[1]]]().matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (!c[4]) continue;
      const type = /t="(\w+)"/.exec(c[3])?.[1]; if (type === 'e') continue;
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[4])?.[1];
      const val = (type === 's' ? shared[+v] || '' : type === 'inlineStr' ? texts(c[4]) : un(v || '')).trim();
      if (val) (rows[c[2]] ||= {})[c[1]] = val;
    }
    tabs[un(/name="([^"]*)"/.exec(m[0])[1]).trim()] = rows;
  }
  return tabs;
}

const num = (x) => { const n = parseFloat(String(x ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const day = (x) => (num(x) > 40000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(num(x)) * 864e5).toISOString().slice(0, 10) : null);
// Sales are written in metres and the godown in feet. The same board must be one size.
const year = (d) => (d ? +d.slice(0, 4) - (d.slice(5, 7) < '04' ? 1 : 0) : ''); // accounts start in April, and so do the numbers
const FEET = { 2.44: 8, 2.14: 7, 1.84: 6, 1.22: 4, 0.92: 3 };
const feet = (x) => FEET[num(x)] ?? num(x);
const size = (l, w) => `${feet(l)}×${feet(w)}`;
const txt = (x) => (!x || x === '-' ? '' : x);

/** Each tab must still have its headings where we expect them, or we keep the last good copy. */
const HEADS = {
  Abstract: [3, { A: /party/i, B: /thick/i, C: /item/i, F: /grade/i, G: /face/i, H: /brand/i, K: /contract/i }],
  'Pressing Report': [3, { C: /contract/i, D: /date/i, F: /thick/i, G: /item/i, H: /grade/i, K: /sheets/i, L: /reface/i }],
  'Godown Inward': [3, { C: /date/i, D: /thick/i, E: /item/i, H: /direct/i, I: /mat/i }],
  'Order Entry': [3, { C: /order/i, D: /date/i, E: /party/i, F: /thick/i, G: /item/i, M: /sheets/i }],
  'Sales Entry': [3, { C: /dc/i, D: /inv/i, F: /date/i, H: /party/i, I: /thick/i, J: /item/i, R: /ba/i, S: /gst/i, T: /amount/i }],
};
function parse(buf) {
  const T = readTabs(buf);
  for (const [tab, [row, cols]] of Object.entries(HEADS)) {
    if (!T[tab]) throw new Error(`The tab "${tab}" is missing from the sheet`);
    for (const [c, re] of Object.entries(cols)) if (!re.test(T[tab][row]?.[c] || '')) throw new Error(`Column ${c} of "${tab}" has changed in the sheet`);
  }
  const rows = (tab, from = 5) => Object.keys(T[tab]).map(Number).filter((n) => n >= from).sort((a, b) => a - b).map((n) => ({ n, ...T[tab][n] }));
  const pressed = rows('Pressing Report').map((r) => ({ date: day(r.D), team: r.C || '', shift: r.E || '', th: r.F || '', item: r.G || '', grade: txt(r.H), size: size(r.I, r.J), n: num(r.K), reface: num(r.L) })).filter((r) => r.date && r.n + r.reface > 0);
  const inward = rows('Godown Inward').map((r) => ({ date: day(r.C), th: r.D || '', item: r.E || '', size: size(r.F, r.G), n: num(r.H) + num(r.I) })).filter((r) => r.date && r.n > 0);
  const orders = {};
  for (const r of rows('Order Entry')) {
    if (!r.C || !num(r.M)) continue;
    const o = (orders[`${r.C}/${year(day(r.D))}`] ||= { key: `S${num(r.C) || r.C}/${year(day(r.D))}`, no: String(num(r.C) || r.C), date: day(r.D), party: r.E || '', lines: [] });
    o.lines.push({ th: r.F || '', item: r.G || '', grade: txt(r.H), face: txt(r.I), brand: txt(r.J), size: size(r.K, r.L), n: num(r.M) });
  }
  // One delivery challan is one bill. Its amounts are written on its first line, or line by line.
  const bills = {};
  for (const r of rows('Sales Entry')) {
    if (!num(r.P) || !day(r.F)) continue;
    const no = r.C ? String(num(r.C) || r.C) : '', key = no ? `D${no}/${year(day(r.F))}` : `R${[day(r.F), r.H, r.I, r.J, r.K, r.M, r.N, r.O, num(r.P)].join('/')}`;
    const b = (bills[key] ||= { key, dc: no, inv: '', date: day(r.F), party: r.H || '', vehicle: '', lines: [], ba: 0, gst: 0, amt: 0 });
    if (r.D && !b.inv) b.inv = num(r.D) ? String(num(r.D)) : r.D;
    if (r.U && !b.vehicle) b.vehicle = r.U;
    b.ba += num(r.R); b.gst += num(r.S); b.amt += num(r.T);
    b.lines.push({ date: day(r.F), th: r.I || '', item: r.J || '', grade: txt(r.K), face: txt(r.L), brand: txt(r.M), size: size(r.N, r.O), n: num(r.P), ...(num(r.T) ? { amt: num(r.T) } : {}) });
  }
  const sales = Object.values(bills).map(({ ba, gst, amt, ...b }) => ({ ...b, gst: Math.round(gst), total: Math.round(ba || (amt ? amt + gst : 0)) }));
  if (!inward.length || !sales.length || !pressed.length) throw new Error('The sheet came back empty');

  // The lists, most used first, so the usual answer is the first button
  const used = {}; const use = (k, v, n) => { if (v) { (used[k] ||= {})[v] = (used[k][v] || 0) + n; } };
  for (const l of [...pressed, ...inward, ...sales.flatMap((b) => b.lines), ...Object.values(orders).flatMap((o) => o.lines)]) for (const k of ['item', 'th', 'size', 'grade', 'face', 'brand']) use(k, l[k], l.n);
  for (const b of sales) { use('party', b.party, 1); use('vehicle', b.vehicle, 1); }
  const col = (c) => rows('Abstract', 4).map((r) => txt(r[c])).filter(Boolean);
  const list = (k, extra) => [...new Set([...extra, ...Object.keys(used[k] || {})])].sort((a, b) => (used[k]?.[b] || 0) - (used[k]?.[a] || 0));
  // The table of what goes into each grade, printed on the 15 Delight format. Empty rows between the grades are kept.
  const f = T[Object.keys(T).find((n) => /^15 Delight/i.test(n))] || {}, top = Number(Object.keys(f).find((n) => /^PRODUCT DESC/i.test(f[n].S || ''))), guide = []; let gap = 0;
  if (top) for (let n = top + 1; n < top + 40 && gap < 3; n++) { const r = f[n] || {}; if (r.O && r.S) { while (gap--> 0) guide.push(null); gap = 0; guide.push([r.O, r.Q || '', r.S]); } else gap++; }
  return {
    pressed, inward, orders: Object.values(orders), sales, guide,
    lists: { item: list('item', col('C')), th: list('th', col('B')), size: list('size', ['8×4', '7×4', '6×4', '8×3', '7×3', '6×3']), grade: list('grade', col('F')), face: list('face', col('G')), brand: list('brand', col('H')), party: list('party', col('A')), team: [...new Set(['Company', ...col('K')])], vehicle: list('vehicle', col('I')), shift: [...new Set([...['15', '10', '7'].flatMap((x) => [`${x} Delight - DAY`, `${x} Delight - NIGHT`]), ...col('L').map(shiftName)])] },
  };
}
async function download(id) {
  if (!/^[\w-]{20,}$/.test(id || '')) throw new Error('The Google Sheet is not connected yet');
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok || !/spreadsheetml/.test(res.headers.get('content-type') || '')) throw new Error('Google did not let us read the sheet. Check that it is still shared.');
  return Buffer.from(await res.arrayBuffer());
}
module.exports = { parse, download };
