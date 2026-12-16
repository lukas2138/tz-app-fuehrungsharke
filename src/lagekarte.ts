// Übergabe eines festgeschriebenen Standes an die App „Lagekarte“ auf demselben Gerät.
//
// Gleicher Ablauf wie in tz-app-memo. Die Apps laufen unter verschiedenen Adressen;
// ihr Speicher ist getrennt. Deshalb:
//   1. Hier wird die Lagekarte in einem neuen Fenster/Tab mit „#fuehrungsharke-empfang“ geöffnet.
//   2. Die Lagekarte meldet sich mit { art: 'tz-lagekarte-bereit' }.
//   3. Hier wird die PDF (mit eingebetteten Daten „tz-fuehrungsharke.json“) geschickt: { art: 'tz-fuehrungsharke', name, pdf }.
//   4. Die Lagekarte antwortet mit { art: 'tz-lagekarte-ergebnis', ok, text }.
// Es werden nur Nachrichten des geöffneten Fensters und von bekannten Adressen angenommen.
//
// Ist die Lagekarte bereits in einem Tab geöffnet, geht die Harke dorthin statt in einen neuen Tab:
// Die Brücke (unsichtbares iframe „bruecke.html“ der Lagekarte) erreicht über BroadcastChannel alle offenen Lagekarte-Tabs.
//   hier → Brücke: { art: 'tz-lagekarte-suchen' } | { art: 'tz-fuehrungsharke', pdf }
//   Brücke → hier: { art: 'tz-lagekarte-bruecke-bereit' } | { art: 'tz-lagekarte-tabs', tabs } | { art: 'tz-lagekarte-ergebnis', ok, text } | { art: 'tz-lagekarte-keiner' }

const ADRESSE_TEST = ((import.meta.env.VITE_LAGEKARTE_ADRESSE as string | undefined) ?? '').trim();

/**
 * Die App „Lagekarte“ gibt es noch nicht (Issue #2). Sobald sie Führungsharken annimmt: auf `true` setzen und die Hinweise
 * „noch nicht verfügbar“ in anleitung.html und README.md entfernen. Mit VITE_LAGEKARTE_ADRESSE gilt sie als vorhanden (Test).
 */
export const LAGEKARTE_VORHANDEN: boolean = false || !!ADRESSE_TEST;
export const NOCH_NICHT = 'Die App „Lagekarte“ gibt es noch nicht. Bis dahin die Führungsharke als PDF sichern – die PDF enthält die Daten für eine spätere Übernahme.';

export const LAGEKARTE_ADRESSE = ADRESSE_TEST || 'https://lagekarte.tz-lehrte.de/';

/** Adressen, unter denen die Lagekarte läuft */
export function lagekarteHerkunftErlaubt(origin: string): boolean {
  if (origin === new URL(LAGEKARTE_ADRESSE).origin) return true;
  if (origin === 'https://lagekarte.tz-lehrte.de' || origin === 'https://lukas2138.github.io') return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export interface LagekarteErgebnis {
  ok: boolean;
  text: string;
}

/**
 * Öffnet die Lagekarte und übergibt die PDF. `fenster` muss direkt im Klick geöffnet worden sein
 * (sonst blockiert der Browser das Pop-up); die PDF darf danach noch erzeugt werden.
 */
export function anLagekarteUebergeben(fenster: Window, pdf: Promise<{ name: string; bytes: Uint8Array }>, wartezeit = 30000): Promise<LagekarteErgebnis> {
  return new Promise((ok, fehler) => {
    let gesendet = false;
    const ende = (): void => {
      window.removeEventListener('message', empfang);
      clearTimeout(uhr);
      clearInterval(zu);
    };
    const uhr = setTimeout(() => {
      ende();
      fehler(new Error('Die Lagekarte hat nicht geantwortet. Bitte dort die PDF über „Führungsharke übernehmen“ einlesen.'));
    }, wartezeit);
    const zu = setInterval(() => {
      if (fenster.closed) {
        ende();
        fehler(new Error('Das Fenster der Lagekarte wurde geschlossen.'));
      }
    }, 500);
    const empfang = (ev: MessageEvent): void => {
      if (ev.source !== fenster || !lagekarteHerkunftErlaubt(ev.origin)) return;
      const d = ev.data as { art?: string; ok?: boolean; text?: string } | null;
      if (d?.art === 'tz-lagekarte-bereit' && !gesendet) {
        gesendet = true;
        pdf.then(
          ({ name, bytes }) => fenster.postMessage({ art: 'tz-fuehrungsharke', name, pdf: bytes }, ev.origin),
          (e: unknown) => {
            ende();
            fehler(e instanceof Error ? e : new Error(String(e)));
          }
        );
      }
      if (d?.art === 'tz-lagekarte-ergebnis') {
        ende();
        ok({ ok: !!d.ok, text: String(d.text ?? '') });
      }
    };
    window.addEventListener('message', empfang);
  });
}

/** Name des Lagekarte-Tabs, den diese App öffnet – ein zweites „An Lagekarte übergeben“ verwendet ihn wieder. */
export const LAGEKARTE_FENSTER = 'tz-lagekarte';

export interface LagekarteTab {
  einsatz: string;
  aktiv: number;
}

/** Verbindung zu bereits geöffneten Lagekarten-Tabs über die Brücke. */
export class LagekarteBruecke {
  private rahmen: HTMLIFrameElement | null = null;
  private bereit = false;
  private herkunft = '';
  private offen: ((r: LagekarteErgebnis | null) => void) | null = null;
  /** zuletzt bekannte offene Lagekarte-Tabs */
  tabs: LagekarteTab[] = [];

  constructor(private readonly geaendert: () => void = () => undefined) {
    if (!LAGEKARTE_VORHANDEN || typeof document === 'undefined') return;
    window.addEventListener('message', this.empfang);
    const f = document.createElement('iframe');
    f.src = new URL('bruecke.html', LAGEKARTE_ADRESSE).href;
    f.hidden = true;
    f.tabIndex = -1;
    f.setAttribute('aria-hidden', 'true');
    f.title = 'Verbindung zur Lagekarte';
    document.body.appendChild(f);
    this.rahmen = f;
    // Liste aktuell halten, wenn die Seite wieder in den Vordergrund kommt
    window.addEventListener('focus', () => this.suchen());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.suchen());
  }

  /** Ist ein Lagekarte-Tab bekannt? */
  get vorhanden(): boolean {
    return this.bereit && this.tabs.length > 0;
  }

  suchen(): void {
    if (this.bereit) this.rahmen?.contentWindow?.postMessage({ art: 'tz-lagekarte-suchen' }, this.herkunft);
  }

  /** Stand an den zuletzt genutzten offenen Lagekarte-Tab; null, wenn keiner (mehr) antwortet. */
  senden(pdf: Uint8Array): Promise<LagekarteErgebnis | null> {
    const ziel = this.rahmen?.contentWindow;
    if (!this.bereit || !ziel) return Promise.resolve(null);
    this.offen?.(null);
    return new Promise((ok) => {
      const uhr = setTimeout(() => this.fertig(null), 8000);
      this.offen = (r) => {
        clearTimeout(uhr);
        ok(r);
      };
      ziel.postMessage({ art: 'tz-fuehrungsharke', pdf }, this.herkunft);
    });
  }

  private fertig(r: LagekarteErgebnis | null): void {
    const f = this.offen;
    this.offen = null;
    f?.(r);
  }

  private readonly empfang = (ev: MessageEvent): void => {
    if (!this.rahmen || ev.source !== this.rahmen.contentWindow || !lagekarteHerkunftErlaubt(ev.origin)) return;
    const d = ev.data as { art?: string; tabs?: unknown; ok?: unknown; text?: unknown } | null;
    switch (d?.art) {
      case 'tz-lagekarte-bruecke-bereit':
        this.bereit = true;
        this.herkunft = ev.origin;
        this.suchen();
        break;
      case 'tz-lagekarte-tabs':
        this.tabs = Array.isArray(d.tabs)
          ? (d.tabs as Record<string, unknown>[]).map((t) => ({ einsatz: String(t.einsatz ?? ''), aktiv: Number(t.aktiv) || 0 }))
          : [];
        this.geaendert();
        break;
      case 'tz-lagekarte-ergebnis':
        this.fertig({ ok: !!d.ok, text: String(d.text ?? '') });
        break;
      case 'tz-lagekarte-keiner':
        this.tabs = [];
        this.geaendert();
        this.fertig(null);
        break;
    }
  };
}
