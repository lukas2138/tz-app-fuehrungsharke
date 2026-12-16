// Weitergabe eines festgeschriebenen Standes über Link, QR-Code und Datei.
//   #s=…           kompletter Stand
//   #q=ID.i.n.…    Teil i von n – falls ein Stand nicht in einen QR-Code passt
// Der Teil hinter „#“ wird vom Browser nicht an den Server geschickt – die Daten bleiben beim Nutzer.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { kraefteAusKurzform, type Kraefte } from './kraefte';
import { normalisieren, standNormalisieren, type Stand, type Harke } from './typen';

const VERSION = 1;

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function vonB64url(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/** Zeit auf volle Minute kurz schreiben (Minuten seit 1970, Basis 36), sonst unverändert */
function zeitKurz(iso: string): string {
  const t = new Date(iso).getTime();
  return iso && t > 0 && t % 60000 === 0 && new Date(t).toISOString() === iso ? (t / 60000).toString(36) : iso;
}
function zeitLang(v: unknown): string {
  const t = v == null ? '' : String(v);
  return /^[0-9a-z]+$/.test(t) ? new Date(parseInt(t, 36) * 60000).toISOString() : t;
}

/** Kurzform: Stellen als Listen, leere Angaben am Ende weggelassen; die übergeordnete Stelle als Nummer in der Liste (1 = erste). */
function kompakt(s: Stand): unknown {
  const platz = new Map(s.stellen.map((x, i) => [x.id, i + 1]));
  return {
    v: VERSION,
    u: s.harke,
    n: s.nr,
    e: s.einsatz,
    z: zeitKurz(s.zeit),
    h: s.h,
    s: s.stellen.map((x) => {
      const w = [
        x.id, platz.get(x.ueber) ?? 0, x.z, x.name, x.traeger, x.zusatz.join(','), ...x.st, x.ruf, x.funk === 'r' ? 'r' : '', x.kanal, x.hoch, x.runter, x.mobil,
        x.herkunft, x.bemerkung, x.betrieb.some(Boolean) ? x.betrieb.join(',') : '',
      ];
      while (w.length && !w.at(-1)) w.pop();
      return w;
    }),
  };
}

function langform(o: unknown): Stand {
  if (!o || typeof o !== 'object' || (o as { v?: unknown }).v !== VERSION || !Array.isArray((o as { s?: unknown }).s)) throw new Error('Unbekanntes Datenformat');
  const r = o as Record<string, unknown>;
  const roh = (r.s as unknown[]).filter((w): w is unknown[] => Array.isArray(w));
  const s = standNormalisieren({
    harke: r.u,
    nr: r.n,
    einsatz: r.e,
    zeit: zeitLang(r.z),
    h: r.h,
    stellen: roh.map((w) => ({
      id: w[0], ueber: roh[Number(w[1]) - 1]?.[0], z: w[2], name: w[3], traeger: w[4], zusatz: String(w[5] ?? '').split(','), st: w.slice(6, 9), ruf: w[9], funk: w[10],
      kanal: w[11], hoch: w[12], runter: w[13], mobil: w[14], herkunft: w[15], bemerkung: w[16], betrieb: String(w[17] ?? '').split(','),
    })),
  });
  if (!s || !s.h) throw new Error('Ungültige Daten');
  return s;
}

function packen(o: unknown): string {
  return b64url(deflateSync(strToU8(JSON.stringify(o)), { level: 9 }));
}

function entpacken(str: string): unknown {
  return JSON.parse(strFromU8(inflateSync(vonB64url(str)))) as unknown;
}

/**
 * Feste Adresse der App in Link und QR-Code – unabhängig davon, unter welcher Adresse die App gerade läuft.
 * Eingelesen werden Codes mit jeder Adresse, maßgeblich ist nur der Teil hinter „#“.
 */
export const APP_ADRESSE = 'https://fuehrungsharke.tz-lehrte.de/';
export const basis = (): string => APP_ADRESSE;

/** Link mit dem kompletten Stand. */
export function linkFuer(s: Stand): string {
  return basis() + '#s=' + packen(kompakt(s));
}

/** Höchstlänge eines Links pro QR-Code – darüber wird der Code zu dicht, um ihn vom Bildschirm sicher zu lesen. */
export const QR_MAX_LAENGE = 1300;

/** QR-Code-Inhalte. Passt alles in einen Code, ist es ein #s=-Link, sonst mehrere #q=-Teile. */
export function qrInhalte(s: Stand): string[] {
  const daten = packen(kompakt(s));
  const einzeln = basis() + '#s=' + daten;
  if (einzeln.length <= QR_MAX_LAENGE) return [einzeln];
  const kennung = Math.random().toString(36).slice(2, 8);
  const kopf = basis().length + 4 + kennung.length + 10;
  const stueck = Math.max(200, QR_MAX_LAENGE - kopf);
  const n = Math.ceil(daten.length / stueck);
  return Array.from({ length: n }, (_, i) => `${basis()}#q=${kennung}.${i + 1}.${n}.${daten.slice(i * stueck, (i + 1) * stueck)}`);
}

export interface Teil {
  kennung: string;
  i: number;
  n: number;
  daten: string;
}

/** `kraefte`: Code aus der App „Kräfteübersicht“ – daraus lassen sich Einheiten übernehmen */
export type Gelesen = { art: 'stand'; stand: Stand } | { art: 'kraefte'; kraefte: Kraefte } | { art: 'teil'; teil: Teil };

function deuten(daten: string): Exclude<Gelesen, { art: 'teil' }> {
  const o = entpacken(daten);
  const kraefte = kraefteAusKurzform(o);
  return kraefte ? { art: 'kraefte', kraefte } : { art: 'stand', stand: langform(o) };
}

/** Liest einen Link bzw. QR-Code-Inhalt. */
export function lesen(text: string): Gelesen {
  const t = text.trim();
  const m = t.match(/#s=([A-Za-z0-9_-]+)/);
  if (m?.[1]) return deuten(m[1]);
  const q = t.match(/#q=([a-z0-9]+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]+)/);
  if (q?.[1] && q[4]) return { art: 'teil', teil: { kennung: q[1], i: Number(q[2]), n: Number(q[3]), daten: q[4] } };
  throw new Error('Kein Code einer Führungsharke');
}

/** Sammelt die Teile mehrteiliger QR-Codes; liefert den Inhalt, sobald alle Teile da sind. */
export class TeileSammler {
  private readonly teile = new Map<string, Map<number, Teil>>();

  hinzu(t: Teil): { inhalt?: Exclude<Gelesen, { art: 'teil' }>; vorhanden: number; n: number } {
    const m = this.teile.get(t.kennung) ?? new Map<number, Teil>();
    this.teile.set(t.kennung, m);
    m.set(t.i, t);
    if (m.size < t.n) return { vorhanden: m.size, n: t.n };
    const daten = Array.from({ length: t.n }, (_, i) => m.get(i + 1)?.daten ?? '').join('');
    this.teile.delete(t.kennung);
    return { inhalt: deuten(daten), vorhanden: t.n, n: t.n };
  }
}

// ---------- Datei (JSON) – Sicherung und in der PDF eingebettete Daten ----------

export const DATEI_FORMAT = 'tz-fuehrungsharke';
/** Name der in der PDF eingebetteten Datei */
export const PDF_DATEN = 'tz-fuehrungsharke.json';

export interface Datei {
  format: typeof DATEI_FORMAT;
  version: 1;
  exportiert: string;
  /** In der PDF eines Standes: genau eine Harke, deren `staende` nur diesen Stand enthält */
  harken: Harke[];
}

export function dateiInhalt(harken: Harke[], zeitpunkt = new Date()): string {
  const datei: Datei = {
    format: DATEI_FORMAT,
    version: 1,
    exportiert: zeitpunkt.toISOString(),
    // „eingelesen“ ist nur ein lokaler Vermerk
    harken: harken.map(({ eingelesen: _e, ...u }) => u),
  };
  return JSON.stringify(datei);
}

export function dateiLesen(text: string): Harke[] {
  const KEINE = 'Keine Datei der App „Führungsharke“.';
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error(KEINE);
  }
  if (!o || typeof o !== 'object' || (o as { format?: unknown }).format !== DATEI_FORMAT) throw new Error(KEINE);
  const r = o as Partial<Datei>;
  const liste = (Array.isArray(r.harken) ? r.harken : []).map(normalisieren).filter((e): e is Harke => !!e);
  if (!liste.length) throw new Error('Die Datei enthält keine Führungsharke.');
  return liste;
}
