// Fachlogik der Führungsharke – ohne Oberfläche und Speicher, damit sie testbar bleibt.
//
// Ablauf: Führungsstellen und Einheiten eintragen und einander unterstellen (Arbeitsstand, laufend änderbar) → „Fertigstellen“ schreibt den
// aktuellen Stand mit Datum/Uhrzeit und Prüfsumme fest. Der Arbeitsstand bleibt danach änderbar, der festgeschriebene Stand nicht.

import { ordnen, type Harke, type Staerke, type Stand, type Stelle } from './typen';
import { taktisch } from './zeit';

const hex = (buf: ArrayBuffer): string => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Diese Umgebung bietet keine Prüfsummen (nur über https nutzbar).');
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// ---------- Stellen ----------

/** Jetzt, auf die Minute genau – mehr zeigt die Datum-Zeit-Gruppe nicht */
export function jetztMinute(jetzt = new Date()): string {
  return new Date(Math.floor(jetzt.getTime() / 60000) * 60000).toISOString();
}

export interface Zeile {
  s: Stelle;
  /** 0 = oberste Ebene */
  ebene: number;
}

/** Stellen mit ihrer Ebene, in der Reihenfolge der Harke */
export function zeilen(stellen: Stelle[]): Zeile[] {
  const ebenen = new Map<string, number>();
  return stellen.map((s) => {
    const ebene = s.ueber ? (ebenen.get(s.ueber) ?? -1) + 1 : 0;
    ebenen.set(s.id, ebene);
    return { s, ebene };
  });
}

/** Kennungen der Stelle und aller ihr direkt oder indirekt unterstellten */
export function ast(stellen: Stelle[], id: string): Set<string> {
  const aus = new Set([id]);
  for (const s of stellen) if (aus.has(s.ueber)) aus.add(s.id);
  return aus;
}

/** Stelle eintragen oder ersetzen. Bleibt sie derselben Stelle unterstellt, behält sie ihren Platz, sonst kommt sie dort ans Ende. */
export function setzen(stellen: Stelle[], neu: Stelle): Stelle[] {
  const alt = stellen.find((s) => s.id === neu.id);
  // sich selbst oder einer unterstellten Stelle kann man nichts unterstellen
  const s = alt && ast(stellen, neu.id).has(neu.ueber) ? { ...neu, ueber: alt.ueber } : neu;
  return ordnen(alt && alt.ueber === s.ueber ? stellen.map((x) => (x.id === s.id ? s : x)) : [...stellen.filter((x) => x.id !== s.id), s]);
}

/** Nachbar auf derselben Ebene, mit dem die Stelle beim Verschieben (−1 = hoch, 1 = runter) den Platz tauscht */
export function nachbar(stellen: Stelle[], id: string, richtung: -1 | 1): Stelle | null {
  const s = stellen.find((x) => x.id === id);
  if (!s) return null;
  const reihe = stellen.filter((x) => x.ueber === s.ueber);
  return reihe[reihe.indexOf(s) + richtung] ?? null;
}

/** Innerhalb der Ebene verschieben; unterstellte Stellen gehen mit. */
export function verschieben(stellen: Stelle[], id: string, richtung: -1 | 1): Stelle[] {
  const n = nachbar(stellen, id, richtung);
  if (!n) return stellen;
  const i = stellen.findIndex((x) => x.id === id);
  const j = stellen.indexOf(n);
  const neu = [...stellen];
  [neu[i], neu[j]] = [n, stellen[i] as Stelle];
  return ordnen(neu);
}

/** Stelle entfernen; die ihr unterstellten rücken an ihren Platz eine Ebene höher. */
export function entfernen(stellen: Stelle[], id: string): Stelle[] {
  const weg = stellen.find((s) => s.id === id);
  return weg ? ordnen(stellen.filter((s) => s.id !== id).map((s) => (s.ueber === id ? { ...s, ueber: weg.ueber } : s))) : stellen;
}

export interface StaerkeTeile {
  /** „F/UF/H=“ */
  vorn: string;
  /** Gesamtstärke (wird unterstrichen) */
  gesamt: string;
}

/** Stärke in der Schreibweise F/UF/H=Gesamt – oder null, wenn nichts eingetragen ist. */
export function staerkeTeile(st: Staerke): StaerkeTeile | null {
  if (st.every((v) => !v.trim())) return null;
  const [f, u, h] = st.map((v) => Number(v) || 0) as [number, number, number];
  return { vorn: `${f}/${u}/${h}=`, gesamt: String(f + u + h) };
}

/** Summe aller eingetragenen Stärken; null, wenn keine eingetragen ist */
export function staerkeSumme(stellen: Stelle[]): StaerkeTeile | null {
  const mit = stellen.filter((s) => staerkeTeile(s.st));
  if (!mit.length) return null;
  return staerkeTeile([0, 1, 2].map((i) => String(mit.reduce((n, s) => n + (Number(s.st[i]) || 0), 0))) as Staerke);
}

export const FUNK_NAME = { k: 'Kanal', r: 'Rufgruppe' } as const;

/** Funkangaben wie in der Vorlage, z. B. „Kanal 462 G/U / ↑31 W/U / ↓55 W/U“ oder „Rufgruppe TMO 607“; leer, wenn nichts eingetragen ist */
export function funkText(s: Stelle): string {
  const teile = [s.kanal, s.hoch, s.runter].map((wert, i) => {
    const b = s.betrieb[i] ?? '';
    const t = (s.funk === 'r' ? [b, wert.trim()] : [wert.trim(), [...b].join('/')]).filter(Boolean).join(' ');
    return t && ['', '↑', '↓'][i] + t;
  });
  const da = teile.filter(Boolean);
  return da.length ? `${FUNK_NAME[s.funk]} ${da.join(' / ')}` : '';
}

/** Angaben unter der Bezeichnung, in der Reihenfolge der Vorlage (ohne Bemerkung) */
export const angaben = (s: Stelle): string[] =>
  [s.herkunft.trim(), s.ruf.trim(), funkText(s), s.mobil.trim() && `Mobil: ${s.mobil.trim()}`].filter(Boolean);

// ---------- Stände ----------

const stelleWerte = (s: Stelle): unknown[] => [
  s.id, s.ueber, s.z, s.traeger, s.zusatz, s.name, ...s.st, s.ruf, s.funk, s.kanal, s.hoch, s.runter, s.mobil, s.herkunft, s.bemerkung,
  // erst nachträglich eingeführt (Issue #5): ohne Betriebsart bleibt die Prüfsumme älterer Stände gültig
  ...(s.betrieb.some(Boolean) ? [s.betrieb] : []),
];
const inhalt = (o: { einsatz: string; stellen: Stelle[] }): string => JSON.stringify([o.einsatz, o.stellen.map(stelleWerte)]);

export const pruefsumme = (s: Stand): Promise<string> =>
  sha256(JSON.stringify(['tz-fuehrungsharke-1', s.harke, s.nr, s.zeit, s.einsatz, s.stellen.map(stelleWerte)]));

export interface Pruefergebnis {
  ok: boolean;
  grund?: string;
}

export async function pruefen(s: Stand): Promise<Pruefergebnis> {
  return (await pruefsumme(s)) === s.h ? { ok: true } : { ok: false, grund: 'Inhalt verändert' };
}

/** Zeitliche Reihenfolge, bei gleicher Zeit nach Nummer */
const nachZeit = (a: Stand, b: Stand): number => a.zeit.localeCompare(b.zeit) || Number(a.nr) - Number(b.nr);

/** Der zuletzt festgeschriebene Stand, der dem Arbeitsstand genau entspricht; null, wenn es ungesicherte Änderungen gibt */
export function passenderStand(u: Harke): Stand | null {
  const i = inhalt(u);
  return [...u.staende].sort(nachZeit).reverse().find((s) => inhalt(s) === i) ?? null;
}

export function naechsteNr(u: Harke): string {
  return String(Math.max(0, ...u.staende.map((s) => Number(s.nr) || 0)) + 1);
}

/** Aktuellen Arbeitsstand festschreiben; liefert den neuen Stand. Ohne `zeit` gilt jetzt. */
export async function fertigstellen(u: Harke, zeit = '', jetzt = new Date()): Promise<Stand> {
  if (!u.stellen.length) throw new Error('Bitte zuerst mindestens eine Führungsstelle oder Einheit eintragen.');
  const s: Stand = {
    harke: u.id,
    nr: naechsteNr(u),
    einsatz: u.einsatz,
    zeit: zeit || jetztMinute(jetzt),
    stellen: structuredClone(u.stellen),
    h: '',
  };
  s.h = await pruefsumme(s);
  u.staende = [...u.staende, s].sort(nachZeit);
  return s;
}

/** Arbeitsstand in der Form eines Standes (für die PDF) */
export const arbeitsstand = (u: Harke): Stand => ({ harke: u.id, nr: '', einsatz: u.einsatz, zeit: '', stellen: u.stellen, h: '' });

/** Harke, wie sie mit einem einzelnen Stand weitergegeben wird */
export function alsHarke(s: Stand, ersatzZeit = new Date().toISOString()): Harke {
  const zeit = s.zeit || ersatzZeit;
  return { id: s.harke, einsatz: s.einsatz, stellen: structuredClone(s.stellen), staende: s.h ? [s] : [], erstellt: zeit, geaendert: zeit };
}

/**
 * neu         – Harke war nicht vorhanden
 * uebernommen – neuer Inhalt, auch als Arbeitsstand
 * behalten    – Stände ergänzt bzw. geprüft, der Arbeitsstand auf diesem Gerät weicht ab und bleibt
 * gleich      – alles schon vorhanden
 */
export type Ergebnis = { art: 'neu' | 'uebernommen' | 'behalten' | 'gleich'; harke: Harke; neueStaende: number };

/** Führt eine eingelesene Harke mit der gespeicherten zusammen. Ungesicherte Änderungen werden nie überschrieben. */
export function zusammenfuehren(hier: Harke | null, ein: Harke): Ergebnis {
  if (!hier) return { art: 'neu', harke: ein, neueStaende: ein.staende.length };
  const bekannt = new Set(hier.staende.map((s) => s.h));
  const dazu = ein.staende.filter((s) => !bekannt.has(s.h));
  const basis = passenderStand(hier);
  const leer = !hier.stellen.length && !hier.staende.length;
  const harke: Harke = { ...hier, staende: [...hier.staende, ...dazu].sort(nachZeit) };
  if (inhalt(hier) === inhalt(ein)) return { art: dazu.length ? 'uebernommen' : 'gleich', harke, neueStaende: dazu.length };
  // Ein älterer Stand ändert den Arbeitsstand nicht
  const aelter = !!basis && (ein.geaendert ?? ein.erstellt) <= basis.zeit;
  if (leer || (basis && !aelter)) {
    harke.einsatz = ein.einsatz;
    harke.stellen = ein.stellen;
    return { art: 'uebernommen', harke, neueStaende: dazu.length };
  }
  return { art: aelter && !dazu.length ? 'gleich' : 'behalten', harke, neueStaende: dazu.length };
}

export const einsatzName = (o: { einsatz: string }): string => o.einsatz.trim() || 'Ohne Einsatzbezeichnung';

/** z. B. „Hochwasser · Stand 2 (161030DEZ26)“ */
export const standName = (s: Stand): string => `${einsatzName(s)} · ${s.h ? `Stand ${s.nr} (${taktisch(s.zeit)})` : 'Arbeitsstand'}`;
