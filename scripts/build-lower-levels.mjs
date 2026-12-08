#!/usr/bin/env node
/**
 * Builds data/real/{d2,d3,naia,juco}/{conferences,schools}.csv from the hand-gathered lists
 * in data/raw/*.txt.
 *
 * Raw format: "## confId|Conference Name|Short" header lines, then "Short | Nickname | City | ST" rows.
 * Conference membership, nickname, city and state come from public lists (2026-27).
 * Every other column is an ESTIMATE seeded from the school name, so re-running is stable.
 *
 * Usage: node scripts/build-lower-levels.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const LEVELS = [
  { file: 'd2.txt', dir: 'd2', level: 'D2', enroll: [2, 12], cap: [1500, 5000], acad: [2, 4], publicHint: 0.55, tourney: 'top-8', label: 'Division II' },
  { file: 'd3.txt', dir: 'd3', level: 'D3', enroll: [1, 6], cap: [800, 2600], acad: [3, 5], publicHint: 0.3, tourney: 'top-6', label: 'Division III' },
  { file: 'naia.txt', dir: 'naia', level: 'NAIA', enroll: [1, 4], cap: [900, 3500], acad: [2, 4], publicHint: 0.15, tourney: 'top-8', label: 'NAIA' },
  { file: 'juco.txt', dir: 'juco', level: 'JUCO', enroll: [3, 16], cap: [1000, 4000], acad: [1, 3], publicHint: 0.95, tourney: 'region', label: 'NJCAA Division I' },
];

// State centroids (approximate) for placement; schools get seeded jitter around them.
const CENTROID = {
  AL: [32.8, -86.8], AK: [61.2, -149.9], AZ: [33.4, -112.0], AR: [34.8, -92.3], CA: [36.5, -119.5], CO: [39.2, -105.2],
  CT: [41.6, -72.7], DE: [39.0, -75.5], DC: [38.9, -77.0], FL: [28.3, -81.8], GA: [32.9, -83.6], HI: [21.3, -157.8],
  ID: [43.8, -115.4], IL: [40.0, -89.2], IN: [39.9, -86.3], IA: [42.0, -93.4], KS: [38.5, -97.6], KY: [37.6, -85.3],
  LA: [31.0, -92.0], ME: [44.6, -69.4], MD: [39.1, -76.8], MA: [42.3, -71.8], MI: [43.0, -84.6], MN: [45.4, -93.9],
  MS: [32.7, -89.7], MO: [38.4, -92.5], MT: [46.9, -110.4], NE: [41.2, -98.0], NV: [38.0, -117.0], NH: [43.5, -71.6],
  NJ: [40.2, -74.6], NM: [34.6, -106.2], NY: [42.4, -75.5], NC: [35.6, -79.4], ND: [47.4, -100.4], OH: [40.3, -82.8],
  OK: [35.6, -97.5], OR: [44.6, -122.6], PA: [40.6, -77.6], RI: [41.7, -71.5], SC: [33.9, -80.9], SD: [44.3, -99.4],
  TN: [35.9, -86.4], TX: [31.3, -97.5], UT: [40.3, -111.7], VT: [44.1, -72.7], VA: [37.6, -78.2], WA: [47.3, -121.0],
  WV: [38.6, -80.6], WI: [44.3, -89.6], WY: [42.9, -107.5],
  BC: [49.25, -123.0], PR: [18.2, -66.5], VI: [18.34, -64.93],
};
const ALTITUDE = { CO: 5600, WY: 6200, NM: 4800, UT: 4500, MT: 3500, NV: 3500, ID: 2700, AZ: 1400, SD: 1500, NE: 1500, ND: 1400, KS: 1200, OK: 1100, TX: 700 };

const COLOR_PAIRS = [
  ['#002D72', '#FFC72C'], ['#8C1D40', '#FFC627'], ['#00274C', '#FFCB05'], ['#4B2E83', '#B7A57A'], ['#990000', '#FFFFFF'],
  ['#003366', '#C0C0C0'], ['#006747', '#FFFFFF'], ['#CC0000', '#000000'], ['#13294B', '#E84A27'], ['#000000', '#FDB927'],
  ['#5F259F', '#FFFFFF'], ['#00543C', '#FFC72C'], ['#7A0019', '#FFCC33'], ['#0C2340', '#C99700'], ['#BA0C2F', '#002855'],
  ['#154734', '#B9975B'], ['#1D4F91', '#FFFFFF'], ['#582C83', '#F1B434'], ['#A6192E', '#C8C9C7'], ['#002855', '#E35205'],
  ['#E87722', '#000000'], ['#00843D', '#FFD100'], ['#6F263D', '#A2AAAD'], ['#0033A0', '#C8102E'], ['#3F2A56', '#D4A017'],
  ['#862633', '#000000'], ['#2C5234', '#FFFFFF'], ['#C41E3A', '#FFFFFF'], ['#00205B', '#97999B'], ['#4E2A84', '#B6ACD1'],
];

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rngFor(seed) {
  let a = hash(seed) || 1;
  return () => {
    a ^= a << 13; a >>>= 0; a ^= a >>> 17; a ^= a << 5; a >>>= 0;
    return a / 4294967296;
  };
}
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parseRaw(text) {
  const confs = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('##')) {
      const [id, name, short] = t.slice(2).trim().split('|').map((x) => x.trim());
      cur = { id, name, short, rows: [] };
      confs.push(cur);
    } else {
      const [short, nickname, city, state] = t.split('|').map((x) => x.trim());
      cur.rows.push({ short, nickname, city, state });
    }
  }
  return confs;
}

function guessType(short, L, r) {
  if (/State|^Cal |^UC |University of|^U[A-Z]|^SUNY|CUNY|Tech$|A&M|^Texas A|Community|^Penn State|^Minnesota |^Wisconsin|^Mass |Maritime/.test(short)) return 'public';
  if (/Christian|Baptist|Bible|Wesleyan|Lutheran|Methodist|Nazarene|Adventist|Saint|^St\.|Mary|Concordia|Covenant|Calvin|Messiah|Benedictine|Holy|Catholic|Francis|Dominican|Mercy|Loras|Aquinas/.test(short)) return 'private';
  return r() < L.publicHint ? 'public' : 'private';
}
function guessReligion(short, type) {
  if (type === 'public') return '';
  if (/Saint|^St\.|Mary|Benedictine|Holy|Catholic|Francis|Dominican|Mercy|Loras|Aquinas|Xavier|Ursuline|Assumption|Anselm|Rosary|Carroll|Marian|Madonna|Siena Heights|Felician|Misericordia|Gwynedd|Alvernia|Cabrini|Neumann|Chestnut Hill|Walsh|Thomas More|Belmont Abbey|Benedict|Viterbo|Edgewood|Cardinal Stritch|Clarke|Mount Mercy|Briar Cliff|Newman|Avila|Rockhurst|Quincy|Lewis|Saint Leo|Barry|Spring Hill|Brescia/.test(short)) return 'Catholic';
  if (/Christian|Baptist|Bible|Wesleyan|Lutheran|Methodist|Nazarene|Adventist|Concordia|Covenant|Calvin|Messiah|Bethel|Olivet|Grace|Taylor|Huntington|Indiana Wesleyan|Cedarville|Dordt|Northwestern|Trinity|Judson|Toccoa|Point|Life|Faulkner|Freed|Harding|Oklahoma Baptist|Lee|Union|Cumberland|Campbellsville|Asbury|Houghton|Geneva|Grove City|Wheaton|Hope|Goshen|Bluffton|Mennonite|Tabor|Hesston|Sterling|Friends|Quaker|Earlham|Guilford|Whittier|Malone|George Fox/.test(short)) return 'Protestant';
  return '';
}
const ARENA_KINDS = ['Gymnasium', 'Field House', 'Arena', 'Center', 'Fieldhouse', 'Pavilion', 'Gym'];

function main() {
  const d1 = readFileSync(join(root, 'data/real/d1/schools.csv'), 'utf8');
  const usedIds = new Set(d1.split('\n').slice(1).map((l) => l.split('|')[0]).filter(Boolean));
  const seenNames = new Set();
  const summary = [];

  for (const L of LEVELS) {
    const confs = parseRaw(readFileSync(join(root, 'data/raw', L.file), 'utf8'));
    const header = [
      `# Generated by scripts/build-lower-levels.mjs from data/raw/${L.file}. Do not edit by hand.`,
      `# ${L.label} 2026-27. Membership, nickname, city and state come from public lists.`,
      '# Everything else (coordinates, enrollment, colors, arena, prestige, history) is an ESTIMATE.',
    ];
    const confLines = [...header, 'id|name|short|level|tier|tourneyFormat|autoBid|mediaDeal'];
    const schoolLines = [...header, 'id|name|short|nickname|conf|city|state|lat|lon|type|religion|enroll|acad|primary|secondary|arena|capacity|altFt|prestige|fan|bbPri|ncaa|ff|titles'];
    let count = 0;
    for (const c of confs) {
      const independent = /ind$/.test(c.id);
      confLines.push([c.id, c.name, c.short, L.level, 'mid', independent ? 'none' : L.tourney, independent ? 'no' : 'yes', ''].join('|'));
      for (const row of c.rows) {
        const key = `${L.level}|${row.short}|${row.state}`;
        if (seenNames.has(key)) continue; // same school listed twice in a level: keep first
        seenNames.add(key);
        let id = slug(row.short);
        if (usedIds.has(id)) id = `${id}-${L.dir}`;
        if (usedIds.has(id)) id = `${id}-${slug(row.state)}`;
        usedIds.add(id);
        const r = rngFor(`${L.level}:${row.short}:${row.state}`);
        const between = (lo, hi) => lo + r() * (hi - lo);
        const [clat, clon] = CENTROID[row.state] ?? [39, -95];
        const lat = (clat + between(-1.3, 1.3)).toFixed(2);
        const lon = (clon + between(-1.8, 1.8)).toFixed(2);
        const type = guessType(row.short, L, r);
        const religion = guessReligion(row.short, type);
        const enroll = Math.max(1, Math.round(between(L.enroll[0], L.enroll[1]) * (type === 'public' ? 1.3 : 0.8)));
        const acad = Math.round(between(L.acad[0], L.acad[1]));
        const [primary, secondary] = COLOR_PAIRS[hash(row.short + row.nickname) % COLOR_PAIRS.length];
        const arena = `${row.short} ${ARENA_KINDS[hash(row.short) % ARENA_KINDS.length]}`;
        const capacity = Math.round(between(L.cap[0], L.cap[1]) / 50) * 50;
        const altFt = Math.round(((ALTITUDE[row.state] ?? 500) * between(0.6, 1.2)) / 50) * 50;
        // Prestige within the level (0-100): most programs middling, a few strong.
        const prestige = Math.round(Math.max(5, Math.min(95, 45 + (r() + r() + r() - 1.5) * 50)));
        const fan = Math.max(1, Math.min(5, Math.round(1 + prestige / 30 + between(-0.6, 0.8))));
        const bbPri = Math.max(1, Math.min(5, Math.round(2 + prestige / 40 + between(-0.8, 1))));
        schoolLines.push([id, row.short, row.short, row.nickname, c.id, row.city, row.state, lat, lon, type, religion, enroll, acad,
          primary, secondary, arena, capacity, altFt, prestige, fan, bbPri, 0, 0, 0].join('|'));
        count++;
      }
    }
    mkdirSync(join(root, 'data/real', L.dir), { recursive: true });
    writeFileSync(join(root, 'data/real', L.dir, 'conferences.csv'), confLines.join('\n') + '\n');
    writeFileSync(join(root, 'data/real', L.dir, 'schools.csv'), schoolLines.join('\n') + '\n');
    summary.push(`${L.level}: ${confs.length} conferences, ${count} schools`);
  }
  console.log(summary.join('\n'));
}

main();
