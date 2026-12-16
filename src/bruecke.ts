// Brücke für die App „Kräfteübersicht“, nachgebildet nach tz-app-einsatztagebuch.
//
// Die Kräfteübersicht lädt diese Seite unsichtbar als iframe. Über BroadcastChannel erreicht sie von hier aus alle geöffneten
// Führungsharke-Tabs derselben Adresse. So gehen Einheiten an eine bereits geöffnete Harke, statt jedes Mal einen neuen Tab zu öffnen.
//
// Nachrichten der App (postMessage an dieses iframe):
//   { art: 'tz-fuehrungsharke-suchen' }  → Antwort { art: 'tz-fuehrungsharke-tabs', tabs: [{ einsatz, aktiv }] }
//   { art: 'tz-kraefteuebersicht', pdf } → Antwort { art: 'tz-fuehrungsharke-ergebnis', ok, text } oder { art: 'tz-fuehrungsharke-keiner' }
// Ändert sich die Zahl der offenen Tabs, schickt die Brücke von sich aus { art: 'tz-fuehrungsharke-tabs', … }.

import { KANAL, kraefteHerkunftErlaubt, tabWaehlen, type KanalNachricht, type TabInfo } from './kanal';

const tabs = new Map<string, TabInfo & { gesehen: number }>();
let eltern: string | null = null;

function melden(nachricht: unknown): void {
  if (eltern) window.parent.postMessage(nachricht, eltern);
}

function tabsMelden(): void {
  melden({ art: 'tz-fuehrungsharke-tabs', tabs: [...tabs.values()].map((t) => ({ einsatz: t.einsatz, aktiv: t.aktiv })) });
}

if (window.parent !== window && 'BroadcastChannel' in window) {
  const kanal = new BroadcastChannel(KANAL);
  const offen = new Map<string, (n: { ok: boolean; text: string }) => void>();

  kanal.onmessage = (ev: MessageEvent<KanalNachricht>) => {
    const n = ev.data;
    if (n?.art === 'da') {
      const neu = !tabs.has(n.tab);
      tabs.set(n.tab, { tab: n.tab, einsatz: n.einsatz, aktiv: n.aktiv, sichtbar: n.sichtbar, gesehen: Date.now() });
      if (neu) tabsMelden();
    } else if (n?.art === 'weg') {
      if (tabs.delete(n.tab)) tabsMelden();
    } else if (n?.art === 'ergebnis') {
      offen.get(n.id)?.({ ok: n.ok, text: n.text });
      offen.delete(n.id);
    }
  };

  /** Fragt alle Tabs ab; wartet kurz auf Antworten. */
  async function suchen(): Promise<void> {
    const vorher = Date.now();
    kanal.postMessage({ art: 'frage' } satisfies KanalNachricht);
    await new Promise((ok) => setTimeout(ok, 300));
    for (const [k, t] of tabs) if (t.gesehen < vorher) tabs.delete(k);
  }

  async function zustellen(pdf: Uint8Array): Promise<void> {
    await suchen();
    const ziel = tabWaehlen([...tabs.values()]);
    if (!ziel) {
      melden({ art: 'tz-fuehrungsharke-keiner' });
      tabsMelden();
      return;
    }
    const id = Math.random().toString(36).slice(2);
    const antwort = new Promise<{ ok: boolean; text: string } | null>((ok) => {
      offen.set(id, ok);
      setTimeout(() => ok(null), 4000);
    });
    kanal.postMessage({ art: 'kraefte', an: ziel.tab, id, pdf } satisfies KanalNachricht);
    const r = await antwort;
    offen.delete(id);
    if (r) melden({ art: 'tz-fuehrungsharke-ergebnis', ok: r.ok, text: r.text });
    else {
      tabs.delete(ziel.tab);
      melden({ art: 'tz-fuehrungsharke-keiner' });
      tabsMelden();
    }
  }

  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window.parent || !kraefteHerkunftErlaubt(ev.origin)) return;
    eltern = ev.origin;
    const d = ev.data as { art?: string; pdf?: unknown } | null;
    if (d?.art === 'tz-fuehrungsharke-suchen') void suchen().then(tabsMelden);
    if (d?.art === 'tz-kraefteuebersicht' && (d.pdf instanceof Uint8Array || d.pdf instanceof ArrayBuffer)) {
      void zustellen(d.pdf instanceof Uint8Array ? d.pdf : new Uint8Array(d.pdf));
    }
  });
  // Bereitschaft melden – ohne Daten, daher an jede Adresse
  window.parent.postMessage({ art: 'tz-fuehrungsharke-bruecke-bereit' }, '*');
}
