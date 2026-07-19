'use strict';

// Generates assets/icon.png (1024×1024) — deep-space app icon with a glowing
// play triangle. Pure Node (zlib only). Run: node assets/generate-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 1024;
const buf = Buffer.alloc(S * S * 4);

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

function blend(x, y, rgb, a) {
  if (x < 0 || y < 0 || x >= S || y >= S || a <= 0) return;
  const i = (y * S + x) * 4;
  const ba = buf[i + 3] / 255;
  const oa = a + ba * (1 - a);
  for (let k = 0; k < 3; k++) {
    buf[i + k] = Math.round((rgb[k] * a + buf[i + k] * ba * (1 - a)) / (oa || 1));
  }
  buf[i + 3] = Math.round(oa * 255);
}

function inIcon(x, y) {
  const m = 70;
  const r = 230;
  const nx = clamp(x - m, 0, S - 2 * m);
  const ny = clamp(y - m, 0, S - 2 * m);
  const w = S - 2 * m;
  const dx = Math.max(0, Math.abs(nx - w / 2) - (w / 2 - r));
  const dy = Math.max(0, Math.abs(ny - w / 2) - (w / 2 - r));
  const inside = x >= m && x <= S - m && y >= m && y <= S - m;
  const corner = Math.hypot(dx, dy) <= r;
  return inside && corner;
}

const TOP = hex('#2a1a63');
const BOT = hex('#05060f');
const ACCENT = hex('#8b5cff');
const PLAY = hex('#f0e9ff');

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (!inIcon(x, y)) continue;
    const t = y / S;
    let c = mix(TOP, BOT, Math.pow(t, 0.9));
    const gx = (x - S * 0.5) / S, gy = (y - S * 0.4) / S;
    const gd = Math.hypot(gx, gy);
    const glow = clamp(1 - gd / 0.55, 0, 1);
    c = mix(c, ACCENT, glow * 0.5);
    blend(x, y, c, 1);
  }
}

let seed = 4242;
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
for (let i = 0; i < 100; i++) {
  const sx = 120 + rand() * (S - 240);
  const sy = 120 + rand() * (S - 240);
  const sr = 0.6 + rand() * 1.8;
  const sa = 0.4 + rand() * 0.6;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const d = Math.hypot(dx, dy);
    const a = clamp(1 - d / (sr + 1.2), 0, 1) * sa;
    if (a > 0 && inIcon((sx + dx) | 0, (sy + dy) | 0)) {
      blend((sx + dx) | 0, (sy + dy) | 0, [255, 255, 255], a);
    }
  }
}

// Soft ring
const RCX = 512, RCY = 520, RR = 250;
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (!inIcon(x, y)) continue;
    const d = Math.hypot(x - RCX, y - RCY);
    const ring = clamp(1 - Math.abs(d - RR) / 28, 0, 1);
    if (ring > 0) blend(x, y, ACCENT, ring * 0.55);
    const core = clamp(1 - d / (RR * 0.85), 0, 1);
    if (core > 0) blend(x, y, ACCENT, core * core * 0.18);
  }
}

// Play triangle (pointing right), soft edges
function inTriangle(x, y) {
  // vertices: left-top, left-bottom, right-mid
  const ax = 400, ay = 360;
  const bx = 400, by = 680;
  const cx = 700, cy = 520;
  const area = (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  const a1 = (x * (by - cy) + bx * (cy - y) + cx * (y - by)) / area;
  const a2 = (ax * (y - cy) + x * (cy - ay) + cx * (ay - y)) / area;
  const a3 = (ax * (by - y) + bx * (y - ay) + x * (ay - by)) / area;
  return a1 >= 0 && a2 >= 0 && a3 >= 0;
}

function distToTriangleEdge(x, y) {
  // approximate soft edge via signed distance using 3 segments
  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  return Math.min(
    distSeg(x, y, 400, 360, 400, 680),
    distSeg(x, y, 400, 680, 700, 520),
    distSeg(x, y, 700, 520, 400, 360)
  );
}

for (let y = 340; y < 700; y++) {
  for (let x = 380; x < 720; x++) {
    if (!inIcon(x, y)) continue;
    const inside = inTriangle(x, y);
    const dEdge = distToTriangleEdge(x, y);
    let a = 0;
    if (inside) a = 0.95;
    else a = clamp(1 - dEdge / 10, 0, 1) * 0.9;
    if (a > 0) {
      const lit = mix(PLAY, ACCENT, 0.15);
      blend(x, y, lit, a);
      // soft outer glow
      if (dEdge < 40) blend(x, y, ACCENT, clamp(1 - dEdge / 40, 0, 1) * 0.25);
    }
  }
}

// Write PNG
function crc32(bufData) {
  let c = ~0;
  for (let i = 0; i < bufData.length; i++) {
    c ^= bufData[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeB = Buffer.from(type);
  const crcB = Buffer.alloc(4);
  crcB.writeUInt32BE(crc32(Buffer.concat([typeB, data])));
  return Buffer.concat([len, typeB, data, crcB]);
}

const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  buf.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

const out = path.join(__dirname, 'icon.png');
fs.writeFileSync(out, png);
fs.copyFileSync(out, path.join(__dirname, '..', 'build', 'icon.png'));
console.log('Wrote', out, '(' + png.length + ' bytes)');
