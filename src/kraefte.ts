// Übernahme von Einheiten aus der App „Kräfteübersicht“ (tz-app-kraefteuebersicht): Einheiten werden dort erfasst und hier nur eingeordnet.
// Gelesen werden deren PDF (eingebettete Datei „tz-kraefteuebersicht.json“), Sicherungsdatei, Link und QR-Codes.

import { ordnen, alsStaerke, liste, objekt, str, type Staerke, type Stelle } from './typen';

export const KRAEFTE_FORMAT = 'tz-kraefteuebersicht';
/** Name der in der PDF der Kräfteübersicht eingebetteten Datei */
export const PDF_DATEN_KRAEFTE = 'tz-kraefteuebersicht.json';

export type Spalte = 'a' | 'm' | 'e';
export const SPALTE_NAME: Readonly<Record<Spalte, string>> = { a: 'Angefordert', m: 'Auf dem Marsch', e: 'Einsatzstelle' };

export interface KraefteEinheit {
  id: string;
  z: string;
  name: string;
  st: Staerke;
  herkunft: string;
  bemerkung: string;
  spalte: Spalte;
}

export interface Kraefte {
  einsatz: string;
  einheiten: KraefteEinheit[];
}

function alsEinheit(r: Record<string, unknown>): KraefteEinheit {
  return {
    id: str(r.id), z: str(r.z), name: str(r.name), st: alsStaerke(r.st), herkunft: str(r.herkunft), bemerkung: str(r.bemerkung),
    spalte: r.spalte === 'm' || r.spalte === 'e' ? r.spalte : 'a',
  };
}
const einheiten = (v: Record<string, unknown>[]): KraefteEinheit[] => v.map(alsEinheit).filter((e) => e.id);

/** Datei oder Inhalt der PDF; null, wenn sie nicht aus der Kräfteübersicht stammt */
export function kraefteAusDatei(text: string): Kraefte[] | null {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!objekt(o) || o.format !== KRAEFTE_FORMAT) return null;
  return liste(o.uebersichten).map((u) => ({ einsatz: str(u.einsatz), einheiten: einheiten(liste(u.einheiten)) }));
}

/** Inhalt eines Links bzw. QR-Codes der Kräfteübersicht (deren src/codec.ts, `kompakt`); null, wenn es keiner ist */
export function kraefteAusKurzform(o: unknown): Kraefte | null {
  if (!objekt(o) || !Array.isArray(o.k)) return null;
  if (o.v !== 1) throw new Error('Unbekanntes Datenformat der Kräfteübersicht');
  return {
    einsatz: str(o.e),
    einheiten: einheiten(
      o.k.filter((w): w is unknown[] => Array.isArray(w)).map((w) => ({ id: w[0], spalte: w[1], z: w[2], name: w[3], st: w.slice(7, 10), herkunft: w[10], bemerkung: w[11] }))
    ),
  };
}

/** neu – noch nicht in der Harke; anders – schon da, Angaben weichen ab; gleich – schon da */
export type Abgleich = 'neu' | 'anders' | 'gleich';

const FELDER = ['z', 'name', 'herkunft', 'bemerkung'] as const;

export function abgleich(stellen: Stelle[], e: KraefteEinheit): Abgleich {
  const s = stellen.find((x) => x.id === e.id);
  if (!s) return 'neu';
  return FELDER.every((f) => s[f] === e[f]) && s.st.every((v, i) => v === e.st[i]) ? 'gleich' : 'anders';
}

/**
 * Gewählte Einheiten übernehmen: neue kommen unter `ueber` ans Ende, bei vorhandenen werden nur die Angaben aus der Kräfteübersicht
 * ersetzt – Platz in der Harke, weitere Zeichen und Funkangaben bleiben.
 */
export function kraefteUebernehmen(stellen: Stelle[], gewaehlt: KraefteEinheit[], ueber: string, leer: () => Stelle): Stelle[] {
  const aus = [...stellen];
  for (const { spalte: _, ...e } of gewaehlt) {
    const i = aus.findIndex((x) => x.id === e.id);
    if (i >= 0) aus[i] = { ...(aus[i] as Stelle), ...e };
    else aus.push({ ...leer(), ...e, ueber });
  }
  return ordnen(aus);
}
