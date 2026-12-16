// Lokale Ablage im Browser (localStorage). Nichts verlässt das Gerät.

import { normalisieren, type Harke, type Stelle } from './typen';

const SCHLUESSEL = 'tz-fuehrungsharke-v1';

export function neueId(): string {
  return crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
}

export function alle(): Harke[] {
  try {
    const roh: unknown = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '[]');
    if (!Array.isArray(roh)) return [];
    return roh.map(normalisieren).filter((e): e is Harke => !!e);
  } catch {
    return [];
  }
}

function schreibe(liste: Harke[]): void {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(liste));
  } catch (e) {
    throw new Error('Speicher voll – bitte ältere Harken sichern und löschen. (' + String(e) + ')');
  }
}

export function hole(id: string): Harke | null {
  return alle().find((e) => e.id === id) ?? null;
}

export function speichere(u: Harke): void {
  const liste = alle();
  u.geaendert = new Date().toISOString();
  const i = liste.findIndex((e) => e.id === u.id);
  if (i >= 0) liste[i] = u;
  else liste.push(u);
  schreibe(liste);
}

export function loesche(id: string): void {
  schreibe(alle().filter((e) => e.id !== id));
}

export function leer(): Harke {
  return { id: neueId(), einsatz: '', stellen: [], staende: [], erstellt: new Date().toISOString() };
}

export function leereStelle(ueber: string): Stelle {
  // kurze Kennung: sie steht in jedem QR-Code
  return {
    id: neueId().slice(0, 8), ueber, z: '', traeger: '', zusatz: [], name: '', st: ['', '', ''], ruf: '', funk: 'k', kanal: '', hoch: '', runter: '', betrieb: ['', '', ''], mobil: '', herkunft: '', bemerkung: '',
  };
}
