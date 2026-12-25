import type { FaceParams } from '../core/types';
import { hashString } from '../core/rng';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import type { CourtDesign } from '../data/branding';

/** Canvas paintings that become textures: faces, jerseys, floors, banners and the scoreboard. */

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

/** The same face the menus draw, unrolled around a head. The face looks out at a quarter of the way across. */
export function paintFace(f: FaceParams): HTMLCanvasElement {
  const [c, g] = canvas(1024, 512);
  const skin = skinOf(f);
  const hair = hairOf(f);
  const dark = shade(skin, -0.22);
  g.fillStyle = skin; g.fillRect(0, 0, 1024, 512);
  const cx = 256;
  // Soft shading on the sides, eye sockets and under the cheekbones.
  const soft = (x: number, y: number, rx: number, ry: number, color: string, a: number) => {
    g.save(); g.translate(x, y); g.scale(rx / 100, ry / 100);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 100); gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = a; g.fillStyle = gr; g.fillRect(-100, -100, 200, 200); g.restore();
  };
  const eyeY = 250;
  const dx = 38 + f.eyes * 11;
  soft(cx, 330, 120, 60, shade(skin, 0.18), 0.35);
  soft(cx - dx, eyeY, 42, 30, dark, 0.6); soft(cx + dx, eyeY, 42, 30, dark, 0.6);
  soft(cx - 95, 320, 50, 90, dark, 0.45); soft(cx + 95, 320, 50, 90, dark, 0.45);
  // Hair painted on the scalp, under any 3D hair.
  if (f.hairStyle > 0) {
    const line = 128 + f.hairline * 34;
    g.fillStyle = hair;
    g.globalAlpha = f.hairStyle === 1 ? 0.8 : f.hairStyle === 3 ? 0.72 : 0.95;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(1024, 0); g.lineTo(1024, 300);
    g.quadraticCurveTo(768, 372, 512, 300); g.lineTo(470, 292);
    g.lineTo(430, 262); g.quadraticCurveTo(410, line + 26, 372, line + 6);
    g.quadraticCurveTo(cx, line - 14, 140, line + 6); g.quadraticCurveTo(102, line + 26, 82, 262); g.lineTo(42, 292); g.lineTo(0, 300); g.closePath(); g.fill();
    g.globalAlpha = 1;
  }
  // Beard.
  const mouthY = 338 + f.nose * 8;
  if (f.facialHair) {
    g.fillStyle = hair;
    if (f.facialHair === 1 || f.facialHair === 4) {
      g.globalAlpha = f.facialHair === 1 ? 0.26 : 0.92;
      g.beginPath(); g.moveTo(110, 268); g.quadraticCurveTo(120, 330, 178, 322); g.quadraticCurveTo(cx, 296, 334, 322); g.quadraticCurveTo(392, 330, 402, 268);
      g.lineTo(424, 280); g.quadraticCurveTo(420, 440, cx, 452); g.quadraticCurveTo(92, 440, 88, 280); g.closePath(); g.fill();
      g.globalAlpha = 1;
      g.fillStyle = skin; g.globalAlpha = f.facialHair === 1 ? 0.5 : 1; g.beginPath(); g.ellipse(cx, mouthY + 1, 34 + f.mouth * 12, 13, 0, 0, 7); g.fill(); g.globalAlpha = 1; g.fillStyle = hair;
    }
    if (f.facialHair >= 2) { g.beginPath(); g.ellipse(cx, mouthY - 19, 42, 9, 0, 0, 7); g.fill(); }
    if (f.facialHair === 3) { g.beginPath(); g.ellipse(cx, mouthY + 36, 30, 24, 0, 0, 7); g.fill(); }
  }
  // Eyes.
  for (const s of [-1, 1]) {
    const x = cx + s * dx;
    const rx = 15 + f.eyes * 4;
    g.fillStyle = '#F4F1EC'; g.beginPath(); g.ellipse(x, eyeY, rx, 8.5, 0, 0, 7); g.fill();
    g.fillStyle = '#2A1A12'; g.beginPath(); g.arc(x, eyeY, 7.6, 0, 7); g.fill();
    g.strokeStyle = shade(skin, -0.6); g.lineWidth = 3.4; g.beginPath(); g.ellipse(x, eyeY, rx, 9, 0, Math.PI * 1.06, Math.PI * 1.94); g.stroke();
    g.strokeStyle = f.hairColor >= 7 ? '#7F7F7F' : shade(hair, -0.1); g.lineCap = 'round'; g.lineWidth = 5 + f.eyebrows * 7;
    g.beginPath(); g.moveTo(x - 22, eyeY - 22 + (s > 0 ? -3 : 3)); g.quadraticCurveTo(x, eyeY - 31, x + 22, eyeY - 22 + (s > 0 ? 3 : -3)); g.stroke();
  }
  // Nose shadow and mouth.
  const nw = 13 + f.nose * 9;
  soft(cx, 316, nw * 2, 16, dark, 0.8);
  g.fillStyle = shade(skin, -0.5); g.globalAlpha = 0.6; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * nw * 0.55, 316, 5, 3, 0, 0, 7); g.fill(); } g.globalAlpha = 1;
  const mw = 24 + f.mouth * 16;
  g.fillStyle = f.skin >= 4 ? shade(skin, -0.34) : '#B4675A';
  g.beginPath(); g.moveTo(cx - mw, mouthY); g.quadraticCurveTo(cx, mouthY - 11, cx + mw, mouthY); g.quadraticCurveTo(cx, mouthY + 14, cx - mw, mouthY); g.fill();
  g.strokeStyle = 'rgba(40,14,10,0.75)'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(cx - mw, mouthY); g.quadraticCurveTo(cx, mouthY + 3, cx + mw, mouthY); g.stroke();
  if (f.age >= 45) { g.strokeStyle = shade(skin, -0.28); g.lineWidth = 2; g.globalAlpha = Math.min(0.8, (f.age - 40) / 35); for (const y of [186, 200]) { g.beginPath(); g.moveTo(cx - 56, y); g.quadraticCurveTo(cx, y - 7, cx + 56, y); g.stroke(); } for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 32, 316); g.quadraticCurveTo(cx + s * 50, 334, cx + s * 44, 356); g.stroke(); } g.globalAlpha = 1; }
  if (f.glasses) { g.strokeStyle = '#1B1D22'; g.lineWidth = f.glasses === 2 ? 8 : 4; for (const s of [-1, 1]) { g.beginPath(); g.roundRect(cx + s * dx - 27, eyeY - 18, 54, 36, 9); g.stroke(); g.beginPath(); g.moveTo(cx + s * (dx + 27), eyeY - 6); g.lineTo(cx + s * 175, eyeY - 2); g.stroke(); } g.beginPath(); g.moveTo(cx - dx + 27, eyeY - 6); g.lineTo(cx + dx - 27, eyeY - 6); g.stroke(); }
  return c;
}

export interface Kit { jersey: string; trim: string; numbers: string; word: string }

/** A jersey wrapped around a body: front in the middle, back at the seam. */
export function paintJersey(k: Kit, number: number): HTMLCanvasElement {
  const [c, g] = canvas(1024, 512);
  g.fillStyle = k.jersey; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = k.trim;
  for (const x of [256, 768]) g.fillRect(x - 26, 90, 52, 422);
  g.fillStyle = inkOn(k.trim, k.jersey); for (const x of [256, 768]) { g.fillRect(x - 30, 90, 4, 422); g.fillRect(x + 26, 90, 4, 422); }
  g.fillStyle = k.trim; g.fillRect(0, 0, 1024, 30);
  const ink = inkOn(k.jersey, k.numbers);
  const line = inkOn(ink, k.trim) === k.trim ? k.trim : k.jersey;
  const put = (text: string, x: number, y: number, size: number, max: number) => {
    g.font = `800 ${size}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = line; g.lineWidth = size * 0.07; g.strokeText(text, x, y, max); g.fillStyle = ink; g.fillText(text, x, y, max);
  };
  put(k.word, 512, 118, 74, 300);
  put(String(number), 512, 262, 220, 260);
  for (const x of [0, 1024]) { put(String(number), x, 252, 270, 300); }
  return c;
}

/** What coaches wear: a jacket and tie, or a school polo. */
export function paintTop(kind: 'suit' | 'polo', color: string, accent: string): HTMLCanvasElement {
  const [c, g] = canvas(512, 256);
  g.fillStyle = color; g.fillRect(0, 0, 512, 256);
  if (kind === 'suit') {
    g.fillStyle = '#F3F4F6'; g.beginPath(); g.moveTo(222, 0); g.lineTo(290, 0); g.lineTo(256, 150); g.fill();
    g.fillStyle = accent; g.beginPath(); g.moveTo(250, 14); g.lineTo(262, 14); g.lineTo(265, 118); g.lineTo(256, 134); g.lineTo(247, 118); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(218, 0); g.lineTo(256, 152); g.lineTo(256, 256); g.moveTo(294, 0); g.lineTo(256, 152); g.stroke();
  } else {
    g.fillStyle = accent; g.beginPath(); g.moveTo(226, 0); g.lineTo(286, 0); g.lineTo(272, 34); g.lineTo(256, 20); g.lineTo(240, 34); g.fill();
    g.beginPath(); g.arc(214, 72, 8, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(256, 20); g.lineTo(256, 74); g.stroke();
  }
  return c;
}

export function paintStripes(): HTMLCanvasElement {
  const [c, g] = canvas(512, 64);
  g.fillStyle = '#F2F2F0'; g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#16181D'; for (let i = 0; i < 16; i++) g.fillRect(i * 32, 0, 15, 64);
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
