import type { FaceParams } from '../core/types';
import { hashString } from '../core/rng';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import type { CourtDesign } from '../data/branding';

/** Canvas paintings that become textures: jerseys, floors, banners and the scoreboard. */

export const DISPLAY = "'Barlow Condensed', 'Arial Narrow', sans-serif";
export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (x: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? x * (1 + amt) : x + (255 - x) * amt)));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
export const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
/** Text that can be read on a color. */
export const inkOn = (bg: string, want: string) => (Math.abs(lum(bg) - lum(want)) > 0.28 ? want : lum(bg) > 0.55 ? '#14181F' : '#FFFFFF');

export const skinOf = (f: FaceParams) => SKIN_TONES[f.skin] ?? SKIN_TONES[3];
export const hairOf = (f: FaceParams) => HAIR_COLORS[f.hairColor] ?? HAIR_COLORS[0];

export interface Kit { jersey: string; trim: string; numbers: string; word: string }

/** A jersey laid flat: the front on the left half, the back on the right. body.ts cuts the neck, arms and side panels. */
export function paintJersey(k: Kit, number: number, name: string): HTMLCanvasElement {
  const [c, g] = canvas(1024, 800);
  g.fillStyle = k.jersey; g.fillRect(0, 0, 1024, 800);
  const ink = inkOn(k.jersey, k.numbers);
  const line = inkOn(ink, k.trim) === k.trim ? k.trim : k.jersey;
  const put = (text: string, x: number, y: number, size: number, max: number) => {
    g.font = `800 ${size}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = line; g.lineWidth = size * 0.08; g.strokeText(text, x, y, max); g.fillStyle = ink; g.fillText(text, x, y, max);
  };
  put(k.word, 256, 288, 74, 290);
  put(String(number), 256, 440, 215, 250);
  if (name) put(name.toUpperCase(), 768, 196, 58, 290);
  put(String(number), 768, 370, 270, 300);
  return c;
}

export interface FloorLook extends CourtDesign { conference: string; primary: string; secondary: string; arena: string }

const PX = 36; // per foot
export const FLOOR = { l: 114, w: 74 };

/** The whole playing surface, apron included. */
export function paintFloor(d: FloorLook, logo: HTMLImageElement | null): HTMLCanvasElement {
  const [c, g] = canvas(FLOOR.l * PX, FLOOR.w * PX);
  const X = (ft: number) => (ft + FLOOR.l / 2) * PX;
  const Z = (ft: number) => (ft + FLOOR.w / 2) * PX;
  g.fillStyle = d.woodColor; g.fillRect(0, 0, c.width, c.height);
  // Planks: long, thin, and never quite the same color.
  let h = hashString(`${d.woodColor}${d.centerText}`) || 1;
  const r = () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; };
  // Maple strips two and a quarter inches wide, each its own shade, with a dark seam and a little grain.
  const strip = 7;
  for (let y = 0; y < c.height; y += strip) for (let x = -r() * 220; x < c.width;) {
    const len = 90 + r() * 260; const a = (r() - 0.5) * 0.26;
    g.fillStyle = a > 0 ? `rgba(255,238,208,${a})` : `rgba(74,34,10,${-a})`; g.fillRect(x, y, len, strip);
    g.fillStyle = 'rgba(70,34,12,0.1)'; for (let k = 0; k < 2; k++) g.fillRect(x + r() * len * 0.5, y + 1 + r() * (strip - 2), len * (0.2 + r() * 0.4), 1);
    g.fillStyle = 'rgba(50,24,8,0.2)'; g.fillRect(x, y, 1.4, strip); x += len;
  }
  g.fillStyle = 'rgba(50,24,8,0.13)'; for (let y = 0; y < c.height; y += strip) g.fillRect(0, y, c.width, 1);
  // Paint goes on thin enough that the boards still show.
  const thin = 0.9;
  const border = d.border;
  if (border !== d.woodColor) { g.globalAlpha = thin; g.fillStyle = border; g.beginPath(); g.rect(X(-55), Z(-32), 110 * PX, 64 * PX); g.rect(X(47), Z(-25), -94 * PX, 50 * PX); g.fill('evenodd'); g.globalAlpha = 1; }
  const paintInk = inkOn(d.paint, '#FFFFFF');
  const line = (w = 2 / 12) => { g.strokeStyle = '#FFFFFF'; g.lineWidth = w * PX; };
  for (const s of [-1, 1]) {
    g.save(); g.translate(X(0), Z(0)); g.scale(s * PX, PX);
    // Everything here is in feet, with the baseline at x = 47.
    g.globalAlpha = thin; g.fillStyle = d.paint; g.fillRect(47 - 19, -6, 19, 12);
    g.globalAlpha = 0.16; g.beginPath(); g.arc(28, 0, 6, Math.PI / 2, -Math.PI / 2); g.fill(); g.globalAlpha = 1;
    g.strokeStyle = '#FFFFFF'; g.lineWidth = 2 / 12;
    g.strokeRect(28, -6, 19, 12);
    g.beginPath(); g.arc(28, 0, 6, 0, 7); g.stroke();
    const rx = 41.75;
    const R = 22.146;
    const corner = 21.65;
    const dx = Math.sqrt(R * R - corner * corner);
    g.beginPath(); g.moveTo(47, -corner); g.lineTo(rx - dx, -corner); const a = Math.asin(corner / R); g.arc(rx, 0, R, Math.PI + a, Math.PI - a, true); g.lineTo(47, corner); g.stroke();
    g.beginPath(); g.moveTo(rx + 1.25, -4); g.lineTo(rx, -4); g.arc(rx, 0, 4, -Math.PI / 2, Math.PI / 2, true); g.lineTo(rx + 1.25, 4); g.stroke();
    for (const z of [-6, 6]) for (const x of [40, 36, 33, 30]) { g.beginPath(); g.moveTo(x, z); g.lineTo(x, z + Math.sign(z) * 0.7); g.stroke(); }
    g.restore();
  }
  line(); g.strokeRect(X(-47), Z(-25), 94 * PX, 50 * PX);
  g.beginPath(); g.moveTo(X(0), Z(-25)); g.lineTo(X(0), Z(25)); g.stroke();
  for (const x of [-19, 19]) { g.beginPath(); g.moveTo(X(x), Z(-25)); g.lineTo(X(x), Z(-28)); g.stroke(); }
  g.beginPath(); g.arc(X(0), Z(0), 6 * PX, 0, 7); g.stroke();
  const word = (text: string, x: number, z: number, size: number, rot: number, color: string, max: number, edge?: string) => {
    g.save(); g.translate(X(x), Z(z)); g.rotate(rot); g.font = `800 ${size * PX}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (edge) { g.lineJoin = 'round'; g.strokeStyle = edge; g.lineWidth = size * PX * 0.09; g.strokeText(text, 0, 0, max * PX); }
    g.fillStyle = color; g.fillText(text, 0, 0, max * PX); g.restore();
  };
  if (logo && logo.naturalWidth) { const s = 15 / Math.max(logo.naturalWidth, logo.naturalHeight); const w = logo.naturalWidth * s * PX; const hh = logo.naturalHeight * s * PX; g.drawImage(logo, X(0) - w / 2, Z(0) - hh / 2, w, hh); }
  else word(d.centerText, 0, 0.3, 8.5, 0, d.primary, 30, inkOn(d.primary, '#FFFFFF') === '#FFFFFF' ? '#FFFFFF' : d.secondary);
  const edge = border === d.woodColor ? d.primary : inkOn(border, d.secondary);
  word(d.baselineText, -50.9, 0, 4.6, -Math.PI / 2, edge, 40);
  word(d.baselineText, 50.9, 0, 4.6, Math.PI / 2, edge, 40);
  word(d.arena.toUpperCase(), -24, 28.5, 2.6, 0, edge, 40); word(d.arena.toUpperCase(), 24, 28.5, 2.6, 0, edge, 40);
  if (d.conference) for (const s of [-1, 1]) word(d.conference, s * 37, 0, 3.4, s * Math.PI / 2, paintInk, 11);
  return c;
}

export function paintBanner(lines: string[], bg: string, ink: string): HTMLCanvasElement {
  const [c, g] = canvas(256, 384);
  g.fillStyle = bg; g.fillRect(0, 0, 256, 384); g.strokeStyle = ink; g.lineWidth = 8; g.strokeRect(10, 10, 236, 364);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => { g.font = `800 ${i === lines.length - 1 ? 108 : 48}px ${DISPLAY}`; g.fillText(l, 128, i === lines.length - 1 ? 270 : 76 + i * 56, 220); });
  return c;
}
