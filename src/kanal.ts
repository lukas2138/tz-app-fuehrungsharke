// Verbindung zwischen geöffneten Führungsharke-Tabs und der Brücke (bruecke.html), nachgebildet nach tz-app-einsatztagebuch.
// BroadcastChannel erreicht alle Seiten derselben Adresse (Origin) im selben Browser.

export const KANAL = 'tz-fuehrungsharke-kraefte';

export interface TabInfo {
  tab: string;
  einsatz: string;
  /** Zeitpunkt (ms), zu dem der Tab zuletzt im Vordergrund war */
  aktiv: number;
  sichtbar: boolean;
}

export type KanalNachricht =
  | { art: 'frage' }
  | ({ art: 'da' } & TabInfo)
  | { art: 'weg'; tab: string }
  | { art: 'kraefte'; an: string; id: string; pdf: Uint8Array }
  | { art: 'ergebnis'; id: string; ok: boolean; text: string };

/** Den Tab wählen, der zuletzt im Vordergrund war (sichtbare zuerst). */
export function tabWaehlen(tabs: TabInfo[]): TabInfo | undefined {
  return [...tabs].sort((a, b) => Number(b.sichtbar) - Number(a.sichtbar) || b.aktiv - a.aktiv)[0];
}

/** Adressen, unter denen die App „Kräfteübersicht“ läuft */
export function kraefteHerkunftErlaubt(origin: string): boolean {
  if (origin === 'https://kraefteuebersicht.tz-lehrte.de' || origin === 'https://lukas2138.github.io') return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
