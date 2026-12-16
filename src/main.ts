import './style.css';
import { PDF_DATEN, TeileSammler, dateiInhalt, dateiLesen, linkFuer, lesen, qrInhalte, type Gelesen, type Teil } from './codec';
import { empfangen, scannerAdresse, scannerKennungAusAdresse, verbinden, type Empfaenger, type Sender } from './fernscanner';
import { lagekarteGeraet } from './geraete';
import { LAGEKARTE_ADRESSE, LAGEKARTE_FENSTER, LAGEKARTE_VORHANDEN, LagekarteBruecke, NOCH_NICHT, anLagekarteUebergeben } from './lagekarte';
import { dateiName, pdfErzeugen } from './pdf';
import { datenAuslesen } from './pdfdaten';
import { herunterladen, qrPdf, qrPngSpeichern, qrSvg } from './qr';
import { KameraLeser, codeAusDatei, kameraVerfuegbar } from './qrleser';
import * as speicher from './speicher';
import './thema';
import { ZUSATZ_MAX, staerkeZahl, type Betrieb, type Harke, type Stand, type Stelle } from './typen';
import {
  FUNK_NAME, alsHarke, angaben, arbeitsstand, ast, einsatzName, entfernen, fertigstellen, nachbar, naechsteNr, passenderStand, pruefen, setzen, staerkeSumme, staerkeTeile,
  standName, verschieben, zeilen, zusammenfuehren, type StaerkeTeile,
} from './harke';
import { KANAL, kraefteHerkunftErlaubt, type KanalNachricht } from './kanal';
import { PDF_DATEN_KRAEFTE, SPALTE_NAME, abgleich, kraefteAusDatei, kraefteUebernehmen, type Kraefte } from './kraefte';
import { ACHSE, KATEGORIEN, halbeHoehe, kategorieName, mitTraeger, suchen, zeichen, zeichenSvg, type Zeichen } from './zeichen';
import { datumTaktisch, klartext, taktisch } from './zeit';

// ---------- Hilfen ----------

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} fehlt`);
  return el as T;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z] ?? z);

let toastZeit = 0;
function melden(text: string, dauer = 3500): void {
  const m = $('toast');
  m.textContent = text;
  m.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = window.setTimeout(() => m.classList.remove('sichtbar'), dauer);
}

function fehler(e: unknown): void {
  melden(e instanceof Error ? e.message : String(e), 6000);
}

/** Führt eine Aktion aus, sperrt dabei den Knopf und meldet Fehler. */
async function mitKnopf(knopf: HTMLButtonElement, f: () => Promise<void>): Promise<void> {
  if (knopf.disabled) return;
  knopf.disabled = true;
  try {
    await f();
  } catch (e) {
    fehler(e);
  } finally {
    knopf.disabled = false;
  }
}

/** Wert aus <input type="datetime-local"> (Ortszeit) → ISO */
function vonLokal(wert: string): string {
  if (!wert) return '';
  const d = new Date(wert);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

const AKTIV_SCHLUESSEL = 'tz-fuehrungsharke-aktiv';
const KATEGORIE_SCHLUESSEL = 'tz-fuehrungsharke-kategorie';

// ---------- Zustand ----------

let aktiv: Harke;
/** Prüfsumme des angezeigten Standes; leer = Arbeitsstand */
let ansicht = '';
let renderLauf = 0;

const einsatzFeld = $<HTMLInputElement>('f-einsatz');

/** festgeschriebener Stand, der gerade angezeigt wird (null = Arbeitsstand) */
const gezeigterStand = (): Stand | null => aktiv.staende.find((s) => s.h === ansicht) ?? null;
/** Stand für Link, QR-Code und Lagekarte: der angezeigte oder der, der dem Arbeitsstand unverändert entspricht */
const fertigerStand = (): Stand | null => gezeigterStand() ?? passenderStand(aktiv);
/** Inhalt für PDF und Druck */
const ausgabe = (): Stand => fertigerStand() ?? arbeitsstand(aktiv);

const staerkeHtml = (t: StaerkeTeile | null): string => (t ? `${t.vorn}<u>${t.gesamt}</u>` : '');

// ---------- Liste ----------

function listeRendern(): void {
  const ul = $('harken');
  const liste = speicher.alle().sort((a, b) => (b.geaendert ?? b.erstellt).localeCompare(a.geaendert ?? a.erstellt));
  ul.innerHTML = '';
  for (const u of liste) {
    const li = document.createElement('li');
    const n = u.stellen.length;
    const letzter = u.staende.at(-1);
    li.innerHTML = `<button class="eintrag-liste${u.id === aktiv.id ? ' aktiv' : ''}">
        <span class="liste-symbol${n ? '' : ' zu'}" title="Anzahl der Stellen und Einheiten">${n}</span>
        <span class="liste-text"><strong>${esc(einsatzName(u))}</strong>
        <small>${letzter ? `Stand ${esc(letzter.nr)} · ${taktisch(letzter.zeit)}` : 'Noch kein Stand'}</small></span>
      </button>`;
    li.querySelector('button')?.addEventListener('click', () => {
      laden(u.id);
      document.body.classList.remove('liste-offen');
    });
    ul.appendChild(li);
  }
}

// ---------- Laden / Anzeigen ----------

function laden(id: string, stand = ''): void {
  const u = speicher.hole(id);
  if (!u) return;
  aktiv = u;
  ansicht = stand;
  localStorage.setItem(AKTIV_SCHLUESSEL, id);
  render();
}

/** px je Einheit der Zeichenfläche; Zeichen daneben sind wie in der Vorlage kleiner */
const MASSSTAB = 0.36;
const NEBEN = 0.8;

function stelleHtml(stellen: Stelle[], e: Stelle, fest: boolean): string {
  const haupt = zeichen(e.z);
  const neben = e.zusatz.map(zeichen).filter((z): z is Zeichen => !!z);
  const bild = (z: Zeichen, m: number, traeger = ''): string => {
    const halb = halbeHoehe([z]);
    return `<span style="width:${((z.b[2] - z.b[0]) * m).toFixed(1)}px" title="${esc(z.n)}">${zeichenSvg(z, halb, traeger)}</span>`;
  };
  const achse = Math.max(haupt ? halbeHoehe([haupt]) : 0, neben.length ? halbeHoehe(neben) * NEBEN : 0, 55) * MASSSTAB;
  const fuss = achse + (haupt ? (haupt.b[3] - ACHSE) * MASSSTAB : 12);
  const st = staerkeTeile(e.st);
  const name = esc(e.name.trim() || haupt?.n || 'Stelle');
  const unter = stellen.filter((x) => x.ueber === e.id);
  const pfeil = (richtung: -1 | 1): string =>
    `<button class="knopf klein" data-schieben="${richtung}" aria-label="${name} nach ${richtung < 0 ? 'oben' : 'unten'}" title="Nach ${richtung < 0 ? 'oben' : 'unten'}"${nachbar(stellen, e.id, richtung) ? '' : ' disabled'}>${richtung < 0 ? '▲' : '▼'}</button>`;
  return `<li class="stelle" data-id="${esc(e.id)}" style="--achse:${achse.toFixed(1)}px;--fuss:${fuss.toFixed(1)}px">
      <div class="stelle-zeile${unter.length ? ' mit-unterstellten' : ''}">
        <${fest ? 'div' : 'button type="button" data-bearbeiten title="Bearbeiten"'} class="stelle-inhalt">
          ${haupt || neben.length ? `<span class="stelle-zeichen">${haupt ? bild(haupt, MASSSTAB, e.traeger) : ''}${neben.map((z) => bild(z, MASSSTAB * NEBEN)).join('')}</span>` : ''}
          <span class="stelle-text"><strong>${name}</strong>
            ${st ? `<span class="staerke">${staerkeHtml(st)}</span>` : ''}
            ${angaben(e).map((t) => `<span>${esc(t)}</span>`).join('')}
            ${e.bemerkung.trim() ? `<span class="stelle-bemerkung">${esc(e.bemerkung)}</span>` : ''}
          </span>
        </${fest ? 'div' : 'button'}>
        ${fest ? '' : `<div class="stelle-knoepfe"><button class="knopf klein" data-unter aria-label="${name}: Stelle oder Einheit unterstellen">+ Unterstellen</button>${pfeil(-1)}${pfeil(1)}</div>`}
      </div>
      ${unter.length ? `<ul>${unter.map((x) => stelleHtml(stellen, x, fest)).join('')}</ul>` : ''}
    </li>`;
}

function harkeRendern(): void {
  const stand = gezeigterStand();
  const stellen = (stand ?? aktiv).stellen;
  const summe = staerkeSumme(stellen);
  $('harke-summe').innerHTML = summe ? `Stärke gesamt: ${staerkeHtml(summe)}` : '';
  $('harke').innerHTML =
    stellen.filter((e) => !e.ueber).map((e) => stelleHtml(stellen, e, !!stand)).join('') ||
    '<li class="leer">Noch leer. Mit der obersten Führungsstelle beginnen, z. B. der Einsatzleitung.</li>';
  $('harke-aktionen').hidden = !!stand;
}

function render(): void {
  const stand = gezeigterStand();
  if (!stand) ansicht = '';
  const fest = !!stand;
  if (document.activeElement !== einsatzFeld || fest) einsatzFeld.value = (stand ?? aktiv).einsatz;
  einsatzFeld.readOnly = fest;

  $<HTMLSelectElement>('f-stand').innerHTML =
    '<option value="">Arbeitsstand</option>' +
    [...aktiv.staende].reverse().map((s) => `<option value="${esc(s.h)}">Stand ${esc(s.nr)} · ${taktisch(s.zeit)}</option>`).join('');
  $<HTMLSelectElement>('f-stand').value = ansicht;
  $('stand-hinweis').hidden = !fest;
  $('herkunft').hidden = !aktiv.eingelesen;
  $('aktionen-entwurf').hidden = fest;
  harkeRendern();
  standRendern();
  void pruefungAnzeigen(++renderLauf);
}

/** Anzeigen, die sich bei jeder Änderung des Arbeitsstandes ändern */
function standRendern(): void {
  const stand = gezeigterStand();
  const fertig = fertigerStand();
  const stEl = $('stand');
  stEl.textContent = stand ? `Stand ${stand.nr}` : 'Arbeitsstand';
  stEl.className = 'marke' + (stand ? ' ende' : ' grau');
  stEl.title = stand ? klartext(stand.zeit) : '';
  $('fertig-hinweis').textContent = fertig
    ? `Entspricht Stand ${fertig.nr} (${taktisch(fertig.zeit)}).`
    : aktiv.staende.length
      ? 'Seit dem letzten Stand geändert. Fertigstellen schreibt den jetzigen Stand fest.'
      : 'Schreibt den jetzigen Stand mit Datum und Uhrzeit fest. Danach kann weitergearbeitet werden.';
  $<HTMLButtonElement>('btn-fertig').disabled = !aktiv.stellen.length;
  const teilen = $<HTMLButtonElement>('btn-teilen');
  teilen.disabled = !fertig;
  teilen.title = fertig ? '' : ERST_FERTIG;
  karteKnopfZeigen();
  teilenVorbereiten();
  listeRendern();
}

async function pruefungAnzeigen(lauf: number): Promise<void> {
  const el = $('pruef');
  const stand = gezeigterStand();
  el.hidden = true;
  if (!stand) return;
  let text: string;
  let ok = false;
  try {
    const r = await pruefen(stand);
    ok = r.ok;
    text = r.ok ? '✓ Prüfsumme in Ordnung' : `⚠ ${r.grund}`;
  } catch (e) {
    text = '⚠ ' + (e instanceof Error ? e.message : String(e));
  }
  if (lauf !== renderLauf) return;
  el.hidden = false;
  el.textContent = text;
  el.className = ok ? 'marke' : 'marke warn';
  el.title = `Prüfsumme ${stand.h}`;
}

// ---------- Bearbeiten (nur Arbeitsstand) ----------

function aendern(f: (u: Harke) => void, harke = true): void {
  if (gezeigterStand()) return;
  f(aktiv);
  speicher.speichere(aktiv);
  if (harke) harkeRendern();
  standRendern();
}

einsatzFeld.addEventListener('input', () => aendern((u) => (u.einsatz = einsatzFeld.value), false));
$<HTMLSelectElement>('f-stand').addEventListener('change', () => {
  ansicht = $<HTMLSelectElement>('f-stand').value;
  render();
});
$('btn-arbeitsstand').addEventListener('click', () => {
  ansicht = '';
  render();
});

$('btn-stelle').addEventListener('click', () => neueStelle(''));
$('harke').addEventListener('click', (ev) => {
  const ziel = ev.target as HTMLElement;
  const id = ziel.closest<HTMLElement>('.stelle')?.dataset.id;
  const e = aktiv.stellen.find((x) => x.id === id);
  if (!e || gezeigterStand()) return;
  const schieben = ziel.closest<HTMLElement>('[data-schieben]')?.dataset.schieben;
  if (schieben) {
    const richtung = schieben === '1' ? 1 : -1;
    aendern((u) => (u.stellen = verschieben(u.stellen, e.id, richtung)));
    // Knopf behält den Fokus, damit man weitertippen kann
    document.querySelector<HTMLElement>(`.stelle[data-id="${CSS.escape(e.id)}"] [data-schieben="${richtung}"]`)?.focus();
  } else if (ziel.closest('[data-unter]')) neueStelle(e.id);
  else if (ziel.closest('[data-bearbeiten]')) stelleOeffnen(e, false);
});

// ---------- Stelle bearbeiten ----------

const dlgStelle = $<HTMLDialogElement>('dlg-stelle');
const TEXTFELDER = ['name', 'traeger', 'ruf', 'kanal', 'hoch', 'runter', 'mobil', 'herkunft', 'bemerkung'] as const;
const feld = Object.fromEntries(TEXTFELDER.map((f) => [f, $<HTMLInputElement>(`st-${f}`)])) as Record<(typeof TEXTFELDER)[number], HTMLInputElement>;
const stUeber = $<HTMLSelectElement>('st-ueber');
const stFunk = $<HTMLSelectElement>('st-funk');
const stStaerke = [0, 1, 2].map((i) => $<HTMLInputElement>(`st-st${i}`));
let entwurf: Stelle = speicher.leereStelle('');
let entwurfNeu = false;

/** Auswahl der übergeordneten Stelle; `ohne`: diese und die ihr unterstellten fehlen */
function ueberAuswahl(el: HTMLSelectElement, wert: string, ohne = ''): void {
  const weg = ohne ? ast(aktiv.stellen, ohne) : new Set<string>();
  el.innerHTML =
    '<option value="">– oberste Ebene –</option>' +
    zeilen(aktiv.stellen)
      .filter(({ s }) => !weg.has(s.id))
      .map(({ s, ebene }) => `<option value="${esc(s.id)}">${'\u2003'.repeat(ebene)}${esc(s.name || 'Stelle')}</option>`)
      .join('');
  el.value = wert;
}

function zeichenZeigen(): void {
  const z = zeichen(entwurf.z);
  $('st-zeichen').innerHTML = z ? zeichenSvg(z, 0, entwurf.traeger) : '<span>Zeichen wählen</span>';
  $('st-zeichen').setAttribute('aria-label', z ? `Zeichen: ${z.n} – ändern` : 'Zeichen wählen');
  $('st-traeger-feld').hidden = !mitTraeger(z);
  $('st-zusatz').innerHTML =
    entwurf.zusatz
      .map((id, i) => {
        const n = zeichen(id);
        return `<button type="button" class="zusatz-zeichen" data-zusatz="${i}" title="${esc(n?.n ?? id)} – ändern oder entfernen">${n ? zeichenSvg(n) : '?'}</button>`;
      })
      .join('') + (entwurf.zusatz.length < ZUSATZ_MAX ? `<button type="button" class="knopf klein" data-zusatz="${entwurf.zusatz.length}">+ Zeichen</button>` : '');
}
function staerkeZeigen(): void {
  $('st-st').innerHTML = staerkeHtml(staerkeTeile(entwurf.st)) || '–';
}
const funkFeld = $('st-funk-feld');
/** Betriebsarten der gerade nicht gewählten Funkart – beim Zurückschalten sind sie wieder da */
let betriebAndere: Betrieb = ['', '', ''];

function funkZeigen(): void {
  $('st-kanal-name').textContent = FUNK_NAME[entwurf.funk];
  for (const el of funkFeld.querySelectorAll<HTMLElement>('[data-nur]')) el.hidden = el.dataset.nur !== entwurf.funk;
  for (const el of funkFeld.querySelectorAll('.funk-zeile')) el.classList.toggle('digital', entwurf.funk === 'r');
  const setzeWahl = (art: string, wert: (b: string) => string): void => {
    for (const el of funkFeld.querySelectorAll<HTMLSelectElement>(`select[data-${art}]`)) el.value = wert(entwurf.betrieb[Number(el.dataset[art])] ?? '');
  };
  const analog = entwurf.funk === 'k';
  setzeWahl('sprech', (b) => (analog ? (/[GW]/.exec(b)?.[0] ?? '') : ''));
  setzeWahl('band', (b) => (analog ? (/[OU]/.exec(b)?.[0] ?? '') : ''));
  setzeWahl('modus', (b) => (analog ? '' : b));
}

function stelleOeffnen(e: Stelle, neu: boolean): void {
  entwurf = structuredClone(e);
  entwurfNeu = neu;
  betriebAndere = ['', '', ''];
  $('st-titel').textContent = neu ? 'Stelle oder Einheit hinzufügen' : 'Stelle oder Einheit bearbeiten';
  $('st-entfernen').hidden = neu;
  for (const f of TEXTFELDER) feld[f].value = e[f];
  stFunk.value = e.funk;
  ueberAuswahl(stUeber, e.ueber, neu ? '' : e.id);
  stStaerke.forEach((f, i) => (f.value = e.st[i] ?? ''));
  zeichenZeigen();
  staerkeZeigen();
  funkZeigen();
  dlgStelle.showModal();
}

function neueStelle(ueber: string): void {
  if (gezeigterStand()) return;
  stelleOeffnen(speicher.leereStelle(ueber), true);
  zeichenOeffnen(-1);
}

for (const f of TEXTFELDER) feld[f].addEventListener('input', () => (entwurf[f] = feld[f].value));
feld.traeger.addEventListener('input', zeichenZeigen);
stUeber.addEventListener('change', () => (entwurf.ueber = stUeber.value));
stFunk.addEventListener('change', () => {
  const funk = stFunk.value === 'r' ? 'r' : 'k';
  if (funk === entwurf.funk) return;
  entwurf.funk = funk;
  [entwurf.betrieb, betriebAndere] = [betriebAndere, entwurf.betrieb];
  funkZeigen();
});
for (const el of funkFeld.querySelectorAll<HTMLSelectElement>('.funk-zeile select')) {
  el.addEventListener('change', () => {
    const i = Number(el.dataset.sprech ?? el.dataset.band ?? el.dataset.modus);
    const wahl = (art: string): string => funkFeld.querySelector<HTMLSelectElement>(`[data-${art}="${i}"]`)?.value ?? '';
    entwurf.betrieb[i] = entwurf.funk === 'r' ? wahl('modus') : wahl('sprech') + wahl('band');
  });
}
stStaerke.forEach((f, i) =>
  f.addEventListener('input', () => {
    f.value = staerkeZahl(f.value);
    entwurf.st[i] = f.value;
    staerkeZeigen();
  })
);
$('st-zeichen').addEventListener('click', () => zeichenOeffnen(-1));
$('st-zusatz').addEventListener('click', (ev) => {
  const i = (ev.target as HTMLElement).closest<HTMLElement>('[data-zusatz]')?.dataset.zusatz;
  if (i !== undefined) zeichenOeffnen(Number(i));
});
$('st-abbrechen').addEventListener('click', () => dlgStelle.close());
$('st-entfernen').addEventListener('click', () => {
  const { id } = entwurf;
  const unter = aktiv.stellen.some((x) => x.ueber === id);
  aendern((u) => (u.stellen = entfernen(u.stellen, id)));
  dlgStelle.close();
  melden(unter ? 'Entfernt. Die unterstellten Stellen sind eine Ebene aufgerückt.' : 'Entfernt.');
});
$<HTMLFormElement>('st-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const e = entwurf;
  for (const f of TEXTFELDER) e[f] = e[f].trim();
  if (!mitTraeger(zeichen(e.z))) e.traeger = '';
  if (!e.name) e.name = zeichen(e.z)?.n ?? '';
  if (!e.name) {
    melden('Bitte ein Zeichen wählen oder eine Bezeichnung eintragen.', 5000);
    feld.name.focus();
    return;
  }
  aendern((u) => (u.stellen = setzen(u.stellen, e)));
  dlgStelle.close();
});

// ---------- Zeichenauswahl ----------

const dlgZeichen = $<HTMLDialogElement>('dlg-zeichen');
const zSuche = $<HTMLInputElement>('z-suche');
const zKategorie = $<HTMLSelectElement>('z-kategorie');
zKategorie.innerHTML = '<option value="">Alle Kategorien</option>' + KATEGORIEN.map((k) => `<option value="${esc(k)}">${esc(kategorieName(k))}</option>`).join('');
{
  const k = localStorage.getItem(KATEGORIE_SCHLUESSEL);
  zKategorie.value = k !== null && (k === '' || KATEGORIEN.includes(k)) ? k : (KATEGORIEN[0] ?? '');
}

function rasterRendern(): void {
  $('z-raster').innerHTML =
    suchen(zSuche.value, zKategorie.value)
      .map((z) => `<button type="button" class="zeichen-wahl" data-id="${esc(z.id)}" title="${esc(z.n)} (${esc(kategorieName(z.k))})">${zeichenSvg(z)}<span>${esc(z.n)}</span></button>`)
      .join('') || '<p class="leer">Kein Zeichen gefunden.</p>';
  $('z-raster').scrollTop = 0;
}

/** Welches Zeichen gerade gewählt wird: −1 = Hauptzeichen, sonst Stelle in `zusatz` */
let zeichenZiel = -1;

function zeichenOeffnen(ziel: number): void {
  zeichenZiel = ziel;
  $('z-ohne').textContent = ziel < 0 || ziel >= entwurf.zusatz.length ? 'Ohne Zeichen' : 'Zeichen entfernen';
  zSuche.value = '';
  rasterRendern();
  dlgZeichen.showModal();
  // auf dem Handy nicht gleich die Tastatur öffnen
  if (!matchMedia('(pointer: coarse)').matches) zSuche.focus();
}

function zeichenSetzen(id: string): void {
  if (zeichenZiel >= 0) {
    entwurf.zusatz.splice(zeichenZiel, 1, ...(id ? [id] : []));
    zeichenZeigen();
    dlgZeichen.close();
    return;
  }
  // Die Bezeichnung folgt dem Zeichen, solange sie nicht von Hand geändert wurde
  if (!entwurf.name.trim() || entwurf.name === zeichen(entwurf.z)?.n) entwurf.name = feld.name.value = zeichen(id)?.n ?? '';
  entwurf.z = id;
  zeichenZeigen();
  dlgZeichen.close();
  if (entwurfNeu && !matchMedia('(pointer: coarse)').matches) feld.name.select();
}

let sucheZeit = 0;
zSuche.addEventListener('input', () => {
  clearTimeout(sucheZeit);
  sucheZeit = window.setTimeout(rasterRendern, 120);
});
zKategorie.addEventListener('change', () => {
  localStorage.setItem(KATEGORIE_SCHLUESSEL, zKategorie.value);
  rasterRendern();
});
$('z-raster').addEventListener('click', (ev) => {
  const id = (ev.target as HTMLElement).closest<HTMLElement>('.zeichen-wahl')?.dataset.id;
  if (id) zeichenSetzen(id);
});
$('z-ohne').addEventListener('click', () => zeichenSetzen(''));

// ---------- Fertigstellen ----------

function fertigOeffnen(): void {
  $('fertig-name').textContent = einsatzName(aktiv);
  $('fertig-nr').textContent = naechsteNr(aktiv);
  $<HTMLInputElement>('fertig-zeit').value = '';
  $<HTMLDialogElement>('dlg-fertig').showModal();
}

async function fertigAusfuehren(): Promise<void> {
  const kopie = structuredClone(aktiv);
  const stand = await fertigstellen(kopie, vonLokal($<HTMLInputElement>('fertig-zeit').value));
  aktiv = kopie;
  speicher.speichere(aktiv);
  $<HTMLDialogElement>('dlg-fertig').close();
  render();
  melden(`Stand ${stand.nr} fertiggestellt (${taktisch(stand.zeit)}) – jetzt weitergeben: PDF oder Link & QR-Code.`, 6000);
}

$('btn-uebernehmen').addEventListener('click', () => {
  const s = gezeigterStand();
  if (!s) return;
  $('ueb-name').textContent = standName(s);
  $('ueb-warnung').textContent = passenderStand(aktiv) || !aktiv.stellen.length
    ? 'Der jetzige Arbeitsstand ist als Stand festgeschrieben und geht nicht verloren.'
    : 'Achtung: Der jetzige Arbeitsstand ist nicht festgeschrieben und geht dabei verloren.';
  $('ueb-warnung').classList.toggle('teilen-warnung', !passenderStand(aktiv) && !!aktiv.stellen.length);
  $<HTMLDialogElement>('dlg-uebernehmen').showModal();
});
$('ueb-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-uebernehmen').close());
$('ueb-ok').addEventListener('click', () => {
  const s = gezeigterStand();
  $<HTMLDialogElement>('dlg-uebernehmen').close();
  if (!s) return;
  ansicht = '';
  aktiv.einsatz = s.einsatz;
  aktiv.stellen = structuredClone(s.stellen);
  speicher.speichere(aktiv);
  render();
  melden(`Stand ${s.nr} ist jetzt der Arbeitsstand.`);
});

// ---------- PDF ----------

async function pdfBlob(s = ausgabe(), jetzt = new Date()): Promise<Blob> {
  const r = await pdfErzeugen(s, aktiv.geaendert, jetzt);
  return new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

// Teilen über das Teilen-Menü des Geräts (Web Share API): navigator.share() muss unmittelbar aus dem Klick
// heraus aufgerufen werden – deshalb wird die PDF vorab im Hintergrund erzeugt.
const teilenMoeglich = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
const pdfTeilbar = ((): boolean => {
  if (!teilenMoeglich) return false;
  try {
    return navigator.canShare({ files: [new File(['%PDF'], 'test.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
})();

const standSchluessel = (): string => `${aktiv.id}:${aktiv.geaendert ?? ''}:${ausgabe().h}`;
let fertigePdf: { schluessel: string; blob: Blob; name: string; minute: string } | null = null;
let teilenZeit = 0;

function teilenVorbereiten(): void {
  if (!pdfTeilbar) return;
  clearTimeout(teilenZeit);
  teilenZeit = window.setTimeout(() => {
    const schluessel = standSchluessel();
    const jetzt = new Date();
    const s = ausgabe();
    // Beim Arbeitsstand steht die Uhrzeit in der PDF
    const minute = s.h ? '' : taktisch(jetzt);
    if (fertigePdf?.schluessel === schluessel && fertigePdf.minute === minute) return;
    const name = dateiName(s, '.pdf', jetzt);
    pdfBlob(s, jetzt)
      .then((blob) => {
        if (standSchluessel() === schluessel) fertigePdf = { schluessel, blob, name, minute };
      })
      .catch(() => undefined);
  }, 400);
}

// Uhrzeit der vorbereiteten PDF aktuell halten
const teilenAuffrischen = (): void => {
  if (document.visibilityState === 'visible' && !ausgabe().h) teilenVorbereiten();
};
if (pdfTeilbar) {
  setInterval(teilenAuffrischen, 15_000);
  document.addEventListener('visibilitychange', teilenAuffrischen);
}

function pdfTeilen(): Promise<void> {
  if (fertigePdf?.schluessel === standSchluessel()) {
    const { blob: bereit, name } = fertigePdf;
    const datei = new File([bereit], name, { type: 'application/pdf' });
    // ohne vorheriges await – sonst verfällt die Nutzeraktion
    return navigator.share({ files: [datei], title: `Führungsharke ${aktiv.einsatz}`.trim() }).catch((e: unknown) => {
      if ((e as Error).name === 'AbortError') return;
      herunterladen(bereit, name);
      melden('Teilen wurde vom Browser abgelehnt – PDF gespeichert.', 6000);
    });
  }
  const name = dateiName(ausgabe(), '.pdf');
  return pdfBlob().then((blob) => {
    herunterladen(blob, name);
    melden('Die PDF war noch nicht fertig vorbereitet – sie wurde gespeichert.', 6000);
  });
}

// ---------- Link & QR ----------

const ERST_FERTIG = 'Bitte zuerst fertigstellen – weitergegeben wird ein festgeschriebener Stand.';
let qrStand: Stand | null = null;
let qrCodes: string[] = [];
let qrIndex = 0;

function qrZeigen(): void {
  $('qr').innerHTML = qrSvg(qrCodes[qrIndex] ?? '');
  $('qr-blaettern').hidden = qrCodes.length < 2;
  $('qr-stand').textContent = `Code ${qrIndex + 1} von ${qrCodes.length}`;
}

function teilenOeffnen(): void {
  qrStand = fertigerStand();
  if (!qrStand) throw new Error(ERST_FERTIG);
  qrCodes = qrInhalte(qrStand);
  qrIndex = 0;
  $<HTMLTextAreaElement>('link').value = linkFuer(qrStand);
  $('teilen-umfang').textContent =
    `${standName(qrStand)}. ` + (qrCodes.length > 1 ? `QR-Code: verteilt auf ${qrCodes.length} Codes – alle nacheinander einlesen.` : 'QR-Code: der ganze Stand in einem Code.');
  qrZeigen();
  $<HTMLDialogElement>('dlg-teilen').showModal();
}

// ---------- Einlesen (Link, QR-Code, Datei) ----------

const istLeer = (u: Harke): boolean => !u.stellen.length && !u.staende.length && !u.einsatz.trim();

function uebernehmen(ein: Harke): string {
  const r = zusammenfuehren(speicher.hole(ein.id), ein);
  const u = r.harke;
  if (r.art === 'neu') u.eingelesen = true;
  speicher.speichere(u);
  // die leere Harke vom ersten Start wird nicht mehr gebraucht
  for (const e of speicher.alle()) if (e.id !== u.id && istLeer(e)) speicher.loesche(e.id);
  const name = `„${einsatzName(ein)}“`;
  const letzter = ein.staende.at(-1);
  // Weicht der Arbeitsstand hier ab, wird der eingelesene Stand angezeigt
  laden(u.id, r.art === 'behalten' && letzter ? letzter.h : '');
  switch (r.art) {
    case 'neu':
      return `Führungsharke ${name} eingelesen.`;
    case 'uebernommen':
      return `Führungsharke ${name} aktualisiert.`;
    case 'gleich':
      return `Führungsharke ${name} ist auf diesem Gerät bereits aktuell.`;
    case 'behalten':
      return `${letzter ? `Stand ${letzter.nr} (${taktisch(letzter.zeit)}) ${r.neueStaende ? 'ergänzt' : 'ist schon vorhanden'}. ` : ''}Der Arbeitsstand auf diesem Gerät blieb unverändert.`;
  }
}

/** Inhalt einer Datei als Text; aus einer PDF die eingebetteten Daten der Führungsharke oder Kräfteübersicht */
async function dateiText(datei: File): Promise<string> {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const istPdf = datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name) || new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  if (!istPdf) return new TextDecoder().decode(bytes);
  const text = (await datenAuslesen(bytes, PDF_DATEN)) ?? (await datenAuslesen(bytes, PDF_DATEN_KRAEFTE));
  if (!text) throw new Error('Diese PDF enthält weder eine Führungsharke noch eine Kräfteübersicht.');
  return text;
}

async function dateiEinlesen(datei: File): Promise<void> {
  const text = await dateiText(datei);
  const kraefte = kraefteAusDatei(text);
  if (kraefte) {
    kraefteWaehlen(kraefte);
    return;
  }
  const liste = dateiLesen(text);
  const texte = liste.map(uebernehmen);
  melden(liste.length > 1 ? `${liste.length} Führungsharken eingelesen.` : (texte[0] ?? ''), 7000);
}

// ---------- Einheiten aus der Kräfteübersicht ----------

const dlgKraefte = $<HTMLDialogElement>('dlg-kraefte');
let krListe: Kraefte[] = [];
const krAktiv = (): Kraefte => krListe[Number($<HTMLSelectElement>('kr-welche').value)] ?? { einsatz: '', einheiten: [] };

function kraefteDialog(wahl: boolean): void {
  $('kr-quelle').hidden = wahl;
  $('kr-wahl').hidden = !wahl;
  if (!dlgKraefte.open) dlgKraefte.showModal();
}

/** Auswahl der Einheiten zeigen; liefert, wie viele zur Auswahl stehen */
function kraefteWaehlen(liste: Kraefte[]): number {
  krListe = liste.filter((k) => k.einheiten.length);
  if (!krListe.length) throw new Error('Die Kräfteübersicht enthält keine Einheiten.');
  $('kr-welche').innerHTML = krListe.map((k, i) => `<option value="${i}">${esc(einsatzName(k))} (${k.einheiten.length})</option>`).join('');
  $('kr-welche-feld').hidden = krListe.length < 2;
  // Übernommen wird immer in den Arbeitsstand
  if (gezeigterStand()) {
    ansicht = '';
    render();
  }
  ueberAuswahl($<HTMLSelectElement>('kr-ueber'), '');
  kraefteListe();
  kraefteDialog(true);
  return krAktiv().einheiten.length;
}

function kraefteListe(): void {
  const k = krAktiv();
  const hier = aktiv.einsatz.trim();
  $('kr-einsatz').textContent =
    `Einsatz der Kräfteübersicht: ${einsatzName(k)}.` + (hier && hier !== k.einsatz.trim() ? ` Diese Harke: ${hier}.` : '') + ' Übernommen wird in den Arbeitsstand dieser Harke.';
  $('kr-liste').innerHTML = k.einheiten
    .map((e, i) => {
      const a = abgleich(aktiv.stellen, e);
      const z = zeichen(e.z);
      const st = staerkeTeile(e.st);
      const vermerk = { neu: '', gleich: 'schon in der Harke', anders: 'schon in der Harke, Angaben weichen ab – auswählen zum Aktualisieren' }[a];
      return `<li><label${a === 'gleich' ? ' class="da"' : ''}><input type="checkbox" value="${i}"${a === 'neu' ? ' checked' : ''}${a === 'gleich' ? ' disabled' : ''}>
        <span class="kr-zeichen">${z ? zeichenSvg(z, halbeHoehe([z])) : ''}</span>
        <span class="kr-text"><strong>${esc(e.name || z?.n || 'Einheit')}</strong>
          <span>${[SPALTE_NAME[e.spalte], esc(e.herkunft.trim()), staerkeHtml(st)].filter(Boolean).join(' · ')}</span>
          ${vermerk ? `<small>${vermerk}</small>` : ''}</span></label></li>`;
    })
    .join('');
  kraefteKnopf();
}

const krHaken = (): HTMLInputElement[] => [...$('kr-liste').querySelectorAll<HTMLInputElement>('input:not(:disabled)')];
function kraefteKnopf(): void {
  const n = krHaken().filter((h) => h.checked).length;
  const ok = $<HTMLButtonElement>('kr-ok');
  ok.disabled = !n;
  ok.textContent = n ? `Übernehmen (${n})` : 'Übernehmen';
}

$('btn-kraefte').addEventListener('click', () => {
  $<HTMLInputElement>('kr-link').value = '';
  kraefteDialog(false);
});
$<HTMLInputElement>('kr-datei').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (!datei) return;
  dateiText(datei)
    .then((text) => {
      const k = kraefteAusDatei(text);
      if (!k) throw new Error('Das ist keine Datei der App „Kräfteübersicht“.');
      kraefteWaehlen(k);
    })
    .catch(fehler);
});
$('kr-qr').addEventListener('click', () => {
  dlgKraefte.close();
  qrLesenOeffnen();
});
$<HTMLFormElement>('kr-link-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  try {
    let g;
    try {
      g = lesen($<HTMLInputElement>('kr-link').value);
    } catch {
      throw new Error('Das ist kein vollständiger Link einer Kräfteübersicht.');
    }
    if (g.art !== 'kraefte') throw new Error('Das ist kein vollständiger Link einer Kräfteübersicht.');
    kraefteWaehlen([g.kraefte]);
  } catch (e) {
    fehler(e);
  }
});
$('kr-welche').addEventListener('change', kraefteListe);
$('kr-liste').addEventListener('change', kraefteKnopf);
for (const [id, an] of [['kr-alle', true], ['kr-keine', false]] as const) {
  $(id).addEventListener('click', () => {
    for (const h of krHaken()) h.checked = an;
    kraefteKnopf();
  });
}
$('kr-abbrechen').addEventListener('click', () => dlgKraefte.close());
$<HTMLFormElement>('kr-wahl').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const k = krAktiv();
  const gewaehlt = krHaken().filter((h) => h.checked).map((h) => k.einheiten[Number(h.value)]).filter((e) => !!e);
  const ueber = $<HTMLSelectElement>('kr-ueber').value;
  aendern((u) => {
    u.stellen = kraefteUebernehmen(u.stellen, gewaehlt, ueber, () => speicher.leereStelle(ueber));
    if (!u.einsatz.trim()) u.einsatz = k.einsatz;
  });
  einsatzFeld.value = aktiv.einsatz;
  dlgKraefte.close();
  melden(gewaehlt.length === 1 ? 'Eine Einheit übernommen.' : `${gewaehlt.length} Einheiten übernommen.`);
});

/** PDF, die die App „Kräfteübersicht“ übergeben hat; liefert den Text für die Rückmeldung dort */
async function kraefteAnnehmen(pdf: Uint8Array): Promise<string> {
  const text = await datenAuslesen(pdf, PDF_DATEN_KRAEFTE);
  const k = text ? kraefteAusDatei(text) : null;
  if (!k) throw new Error('Die Führungsharke konnte die Kräfteübersicht nicht lesen.');
  const n = kraefteWaehlen(k);
  return `${n === 1 ? 'Eine Einheit steht' : `${n} Einheiten stehen`} in der Führungsharke zur Auswahl bereit.`;
}

const KRAEFTE_EMPFANG = '#kraefteuebersicht-empfang';

/** Übergabe aus der Kräfteübersicht in einem von ihr geöffneten Tab (#kraefteuebersicht-empfang) */
function kraefteEmpfangen(): void {
  history.replaceState(null, '', location.pathname + location.search);
  const absender = window.opener as Window | null;
  if (!absender) {
    melden('Die App „Kräfteübersicht“ ist nicht mehr erreichbar – bitte dort noch einmal übergeben.', 8000);
    return;
  }
  const empfang = (ev: MessageEvent): void => {
    if (ev.source !== absender || !kraefteHerkunftErlaubt(ev.origin)) return;
    const d = ev.data as { art?: string; pdf?: unknown } | null;
    if (d?.art !== 'tz-kraefteuebersicht' || !(d.pdf instanceof Uint8Array)) return;
    window.removeEventListener('message', empfang);
    const antwort = (ok: boolean, text: string): void => absender.postMessage({ art: 'tz-fuehrungsharke-ergebnis', ok, text }, ev.origin);
    kraefteAnnehmen(d.pdf).then(
      (text) => antwort(true, text),
      (e: unknown) => {
        fehler(e);
        antwort(false, e instanceof Error ? e.message : String(e));
      }
    );
  };
  window.addEventListener('message', empfang);
  // Bereitschaft melden – ohne Daten; die Einheiten kommen nur von der Kräfteübersicht (Prüfung oben)
  absender.postMessage({ art: 'tz-fuehrungsharke-bereit' }, '*');
}

const TAB_ID = Math.random().toString(36).slice(2, 10);
const TITEL = document.title;

/** Für die Kräfteübersicht als bereits geöffneter Tab erreichbar sein (über bruecke.html) */
function tabBereit(): void {
  if (!('BroadcastChannel' in window)) return;
  let zuletztAktiv = document.hasFocus() ? Date.now() : 0;
  const kanal = new BroadcastChannel(KANAL);
  const senden = (n: KanalNachricht): void => kanal.postMessage(n);
  const da = (): void => senden({ art: 'da', tab: TAB_ID, einsatz: aktiv.einsatz, aktiv: zuletztAktiv, sichtbar: document.visibilityState === 'visible' });
  kanal.onmessage = (ev: MessageEvent<KanalNachricht>) => {
    const n = ev.data;
    if (n?.art === 'frage') da();
    if (n?.art !== 'kraefte' || n.an !== TAB_ID || !(n.pdf instanceof Uint8Array)) return;
    kraefteAnnehmen(n.pdf).then(
      (text) => {
        if (document.visibilityState !== 'visible') document.title = `● Neue Einheiten – ${TITEL}`;
        senden({ art: 'ergebnis', id: n.id, ok: true, text });
      },
      (e: unknown) => {
        fehler(e);
        senden({ art: 'ergebnis', id: n.id, ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    );
  };
  const vorne = (): void => {
    zuletztAktiv = Date.now();
    document.title = TITEL;
    da();
  };
  window.addEventListener('focus', vorne);
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? vorne() : da()));
  window.addEventListener('pagehide', () => senden({ art: 'weg', tab: TAB_ID }));
  da();
}

// ---------- QR-Code einlesen ----------

const sammler = new TeileSammler();
const gefunden = new Map<string, Stand>();
/** gelesene Codes der App „Kräfteübersicht“ */
const gefundeneKraefte = new Map<string, Kraefte>();
const teilStand = new Map<string, string>();
const leser = new KameraLeser($<HTMLVideoElement>('qrl-video'), (t) => codeVerarbeiten(t));
let letzterCode = '';

function qrlStatus(text: string, istFehler = false): void {
  const s = $('qrl-status');
  s.textContent = text;
  s.classList.toggle('fehler', istFehler);
}

const kraefteName = (k: Kraefte): string => `Kräfteübersicht ${einsatzName(k)} (${k.einheiten.length} ${k.einheiten.length === 1 ? 'Einheit' : 'Einheiten'})`;

/** Vollständig gelesenen Inhalt merken; liefert seinen Namen */
function inhaltAufnehmen(g: Exclude<Gelesen, { art: 'teil' }>): string {
  if (leser.aktiv) leserStoppen();
  if (g.art === 'stand') {
    gefunden.set(g.stand.h, g.stand);
    return standName(g.stand);
  }
  gefundeneKraefte.set(JSON.stringify(g.kraefte), g.kraefte);
  return kraefteName(g.kraefte);
}

function qrlListe(): void {
  const ul = $('qrl-liste');
  ul.innerHTML = '';
  for (const [, t] of teilStand) ul.insertAdjacentHTML('beforeend', `<li>▦ <span>${esc(t)}</span></li>`);
  for (const s of gefunden.values()) ul.insertAdjacentHTML('beforeend', `<li>✓ <span>${esc(standName(s))}</span></li>`);
  for (const k of gefundeneKraefte.values()) ul.insertAdjacentHTML('beforeend', `<li>✓ <span>${esc(kraefteName(k))}</span></li>`);
  $<HTMLButtonElement>('qrl-uebernehmen').disabled = !gefunden.size && !gefundeneKraefte.size;
}

function teilAufnehmen(t: Teil): void {
  const r = sammler.hinzu(t);
  if (r.inhalt) {
    teilStand.delete(t.kennung);
    qrlStatus(`Alle ${r.n} Codes gelesen: ${inhaltAufnehmen(r.inhalt)}.`);
  } else {
    teilStand.set(t.kennung, `Mehrteiliger Code: ${r.vorhanden} von ${r.n} gelesen`);
    qrlStatus(`Code ${t.i} von ${t.n} gelesen – weiter mit dem nächsten.`);
  }
  qrlListe();
}

function codeVerarbeiten(text: string): void {
  if (text === letzterCode) return;
  letzterCode = text;
  try {
    const g = lesen(text);
    if (g.art === 'teil') teilAufnehmen(g.teil);
    else {
      qrlStatus(`Gelesen: ${inhaltAufnehmen(g)}.`);
      qrlListe();
    }
  } catch {
    qrlStatus('Kein Code einer Führungsharke oder Kräfteübersicht.', true);
  }
}

function leserStoppen(): void {
  leser.stoppen();
  $('qrl-kamera').hidden = true;
  $('qrl-kamera-btn').textContent = '📷 Kamera starten';
}

function qrLesenOeffnen(): void {
  gefunden.clear();
  gefundeneKraefte.clear();
  teilStand.clear();
  letzterCode = '';
  qrlStatus('');
  qrlListe();
  $('qrl-kamera-btn').hidden = !kameraVerfuegbar();
  $<HTMLDialogElement>('dlg-qr-lesen').showModal();
}

// ---------- Neue Harke ----------

function neueHarke(): void {
  if (!istLeer(aktiv)) {
    const u = speicher.leer();
    speicher.speichere(u);
    laden(u.id);
  }
  einsatzFeld.focus();
}

// ---------- Ereignisse ----------

$('btn-liste').addEventListener('click', () => document.body.classList.toggle('liste-offen'));
$('btn-neu').addEventListener('click', neueHarke);

$('btn-fertig').addEventListener('click', fertigOeffnen);
$('fertig-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-fertig').close());
const btnFertigOk = $<HTMLButtonElement>('fertig-ok');
btnFertigOk.addEventListener('click', () => void mitKnopf(btnFertigOk, fertigAusfuehren));

const btnPdf = $<HTMLButtonElement>('btn-pdf');
btnPdf.addEventListener('click', () => void mitKnopf(btnPdf, async () => herunterladen(await pdfBlob(), dateiName(ausgabe(), '.pdf'))));
const btnDrucken = $<HTMLButtonElement>('btn-drucken');
btnDrucken.addEventListener('click', () => {
  // Fenster sofort öffnen (sonst blockiert der Browser das Pop-up), PDF danach hineinladen
  const w = window.open('', '_blank');
  void mitKnopf(btnDrucken, async () => {
    try {
      const blob = await pdfBlob();
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url;
      else herunterladen(blob, dateiName(ausgabe(), '.pdf'));
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      w?.close();
      throw e;
    }
  });
});
const btnPdfTeilen = $<HTMLButtonElement>('btn-pdf-teilen');
btnPdfTeilen.hidden = !pdfTeilbar;
btnPdfTeilen.addEventListener('click', () => void mitKnopf(btnPdfTeilen, pdfTeilen));

$('btn-teilen').addEventListener('click', () => {
  try {
    teilenOeffnen();
  } catch (e) {
    fehler(e);
  }
});
$('qr-zurueck').addEventListener('click', () => {
  qrIndex = (qrIndex - 1 + qrCodes.length) % qrCodes.length;
  qrZeigen();
});
$('qr-weiter').addEventListener('click', () => {
  qrIndex = (qrIndex + 1) % qrCodes.length;
  qrZeigen();
});
$('btn-link-kopieren').addEventListener('click', () => {
  const t = $<HTMLTextAreaElement>('link').value;
  navigator.clipboard.writeText(t).then(
    () => melden('Link kopiert.'),
    () => {
      $<HTMLTextAreaElement>('link').select();
      melden('Bitte den markierten Link kopieren.');
    }
  );
});
const btnLinkTeilen = $<HTMLButtonElement>('btn-link-teilen');
btnLinkTeilen.hidden = !('share' in navigator);
btnLinkTeilen.addEventListener('click', () => {
  navigator.share({ title: `Führungsharke ${qrStand ? standName(qrStand) : ''}`, url: $<HTMLTextAreaElement>('link').value }).catch(() => undefined);
});
const btnQrPng = $<HTMLButtonElement>('btn-qr-png');
btnQrPng.addEventListener('click', () =>
  void mitKnopf(btnQrPng, () =>
    qrPngSpeichern(qrCodes[qrIndex] ?? '', dateiName(qrStand ?? ausgabe(), qrCodes.length > 1 ? `_QR_${qrIndex + 1}von${qrCodes.length}.png` : '_QR.png'))
  )
);
const btnQrPdf = $<HTMLButtonElement>('btn-qr-pdf');
btnQrPdf.addEventListener('click', () =>
  void mitKnopf(btnQrPdf, async () => {
    const bytes = await qrPdf(qrCodes, `Führungsharke ${standName(qrStand ?? ausgabe())}`);
    herunterladen(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), dateiName(qrStand ?? ausgabe(), '_QR-Codes.pdf'));
  })
);

// ---------- Übergabe an die Lagekarte ----------

const btnKarte = $<HTMLButtonElement>('btn-lagekarte');
const bruecke = new LagekarteBruecke(() => karteKnopfZeigen());

function karteKnopfZeigen(): void {
  const tab = bruecke.tabs[0];
  btnKarte.classList.toggle('wartet', !LAGEKARTE_VORHANDEN);
  $('btn-verbinden').classList.toggle('wartet', !LAGEKARTE_VORHANDEN);
  btnKarte.disabled = LAGEKARTE_VORHANDEN && !fertigerStand();
  btnKarte.title = !LAGEKARTE_VORHANDEN
    ? NOCH_NICHT
    : !fertigerStand()
      ? ERST_FERTIG
      : tab
        ? `Die Lagekarte ist bereits geöffnet${tab.einsatz ? ` („${tab.einsatz}“)` : ''} – die Harke geht in diesen Tab.`
        : 'Öffnet die Lagekarte in einem neuen Tab.';
  if (!LAGEKARTE_VORHANDEN) $('btn-verbinden').title = NOCH_NICHT;
}

function karteNeuerTab(s: Stand): void {
  // Fenster direkt im Klick öffnen, sonst blockiert der Browser das Pop-up.
  // Der feste Fenstername sorgt dafür, dass ein von hier geöffneter Tab wiederverwendet wird.
  const w = window.open(LAGEKARTE_ADRESSE + '#fuehrungsharke-empfang', LAGEKARTE_FENSTER);
  if (!w) {
    fehler(new Error('Die Lagekarte konnte nicht geöffnet werden (Pop-up blockiert?). Alternativ die PDF speichern und dort einlesen.'));
    return;
  }
  const pdf = pdfErzeugen(s).then((r) => ({ name: dateiName(s, '.pdf'), bytes: r.bytes }));
  void mitKnopf(btnKarte, async () => {
    melden('Lagekarte wird geöffnet …');
    const r = await anLagekarteUebergeben(w, pdf);
    melden((r.ok ? '✓ ' : '⚠ ') + r.text, 8000);
  });
}

function karteUebergeben(aufDiesemGeraet = false): void {
  if (!LAGEKARTE_VORHANDEN) {
    melden(NOCH_NICHT, 8000);
    return;
  }
  const s = fertigerStand();
  if (!s) {
    fehler(new Error(ERST_FERTIG));
    return;
  }
  if (anderesGeraet.gekoppelt && !aufDiesemGeraet) {
    void mitKnopf(btnKarte, () => anderesGeraet.uebergeben(async () => (await pdfErzeugen(s)).bytes));
    return;
  }
  if (!bruecke.vorhanden) {
    karteNeuerTab(s);
    return;
  }
  void mitKnopf(btnKarte, async () => {
    melden('Führungsharke wird an die geöffnete Lagekarte übergeben …');
    const r = await bruecke.senden((await pdfErzeugen(s)).bytes);
    if (r) {
      melden((r.ok ? '✓ ' : '⚠ ') + r.text + (r.ok ? ' Die Lagekarte ist bereits in einem Tab geöffnet – bitte dorthin wechseln.' : ''), 10000);
      return;
    }
    melden('Die Lagekarte ist nicht mehr geöffnet. Bitte noch einmal „→ An Lagekarte übergeben“ tippen – sie öffnet sich dann neu.', 8000);
  });
}
const anderesGeraet = lagekarteGeraet({ app: 'fuehrungsharke', melden, lokal: () => karteUebergeben(true) });
btnKarte.addEventListener('click', () => karteUebergeben());

$('btn-loeschen').addEventListener('click', () => {
  $('loeschen-name').textContent = einsatzName(aktiv);
  $<HTMLDialogElement>('dlg-loeschen').showModal();
});
$('loeschen-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-loeschen').close());
$('loeschen-sichern').addEventListener('click', () => btnPdf.click());
$('loeschen-ok').addEventListener('click', () => {
  speicher.loesche(aktiv.id);
  $<HTMLDialogElement>('dlg-loeschen').close();
  const rest = speicher.alle();
  const naechste = rest[0] ?? speicher.leer();
  if (!rest.length) speicher.speichere(naechste);
  laden(naechste.id);
  melden('Führungsharke gelöscht.');
});

const btnAlle = $<HTMLButtonElement>('btn-alle-sichern');
btnAlle.addEventListener('click', () =>
  void mitKnopf(btnAlle, async () => {
    const blob = new Blob([dateiInhalt(speicher.alle())], { type: 'application/json' });
    herunterladen(blob, `Fuehrungsharken_Sicherung_${datumTaktisch(new Date())}.json`);
  })
);
$<HTMLInputElement>('datei-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) dateiEinlesen(datei).catch(fehler);
});

$('btn-qr-lesen').addEventListener('click', qrLesenOeffnen);
$('qrl-kamera-btn').addEventListener('click', () => {
  if (leser.aktiv) {
    leserStoppen();
    return;
  }
  $('qrl-kamera').hidden = false;
  $('qrl-kamera-btn').textContent = '■ Kamera stoppen';
  leser.starten().catch((e: unknown) => {
    leserStoppen();
    qrlStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), true);
  });
});
$<HTMLInputElement>('qrl-datei').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const dateien = [...(input.files ?? [])];
  input.value = '';
  void (async () => {
    for (const d of dateien) {
      const t = await codeAusDatei(d).catch(() => null);
      if (t) codeVerarbeiten(t);
      else qrlStatus(`In „${d.name}“ wurde kein QR-Code gefunden.`, true);
    }
  })();
});

// ---------- Handy als Scanner (PC-Seite) ----------

let empfaenger: Empfaenger | null = null;

function handyStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('qrl-handy-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function handyBeenden(): void {
  empfaenger?.beenden();
  empfaenger = null;
  $('qrl-handy').hidden = true;
  $('qrl-handy-btn').hidden = false;
}

async function handyKoppeln(): Promise<void> {
  if (leser.aktiv) leserStoppen();
  $('qrl-handy').hidden = false;
  $('qrl-handy-btn').hidden = true;
  $('qrl-handy-qr').innerHTML = '';
  handyStatus('Verbindung wird vorbereitet …');
  try {
    empfaenger = await empfangen({
      verbunden: (geraet) => handyStatus(`✓ Handy verbunden (${geraet}) – QR-Codes jetzt mit dem Handy scannen.`, 'ok'),
      getrennt: () => handyStatus('Handy getrennt. Zum erneuten Verbinden den Code noch einmal scannen.'),
      fehler: (t) => handyStatus(t, 'fehler'),
      code: (text) => {
        letzterCode = '';
        codeVerarbeiten(text);
        const st = $('qrl-status');
        return { ok: !st.classList.contains('fehler'), text: st.textContent || 'Übertragen.' };
      },
    });
    $('qrl-handy-qr').innerHTML = qrSvg(scannerAdresse(empfaenger.kennung));
    handyStatus('Warte auf das Handy …');
  } catch (e) {
    handyStatus(e instanceof Error ? e.message : String(e), 'fehler');
  }
}

$('qrl-handy-btn').addEventListener('click', () => void handyKoppeln());
$('qrl-handy-ende').addEventListener('click', handyBeenden);

// ---------- Scanner-Modus (Handy-Seite) ----------

let sender: Sender | null = null;
let fsLeser: KameraLeser | null = null;
let fsLetzter = '';

function fsStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('fs-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function fsKameraStarten(): void {
  if (!fsLeser || fsLeser.aktiv) return;
  $('fs-kamera').hidden = false;
  $('fs-kamera-btn').hidden = true;
  fsLeser.starten().catch((e: unknown) => {
    $('fs-kamera').hidden = true;
    $('fs-kamera-btn').hidden = false;
    fsStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), 'fehler');
  });
}

function scannerModus(kennung: string): void {
  $<HTMLDialogElement>('dlg-fernscanner').showModal();
  fsLeser = new KameraLeser($<HTMLVideoElement>('fs-video'), (text) => {
    if (text === fsLetzter || !sender) return;
    fsLetzter = text;
    sender.senden(text);
    fsStatus('Gesendet – warte auf den PC …');
  });
  verbinden(kennung, {
    verbunden: () => {
      fsStatus('✓ Mit dem PC verbunden – QR-Code vor die Kamera halten.', 'ok');
      fsKameraStarten();
    },
    getrennt: () => {
      fsStatus('Verbindung zum PC beendet.', 'fehler');
      fsLeser?.stoppen();
    },
    fehler: (t) => fsStatus(t, 'fehler'),
    antwort: (ok, text) => {
      fsStatus(`${ok ? '✓' : '⚠'} PC: ${text}`, ok ? 'ok' : 'fehler');
      $('fs-liste').insertAdjacentHTML('afterbegin', `<li>${ok ? '✓' : '⚠'} <span>${esc(text)}</span></li>`);
      if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
      if (!ok) setTimeout(() => (fsLetzter = ''), 2500);
    },
  })
    .then((s) => (sender = s))
    .catch((e: unknown) => fsStatus(e instanceof Error ? e.message : String(e), 'fehler'));
}

$('fs-kamera-btn').addEventListener('click', fsKameraStarten);
$('fs-ende').addEventListener('click', () => {
  fsLeser?.stoppen();
  sender?.beenden();
  sender = null;
  history.replaceState(null, '', location.pathname + location.search);
  $<HTMLDialogElement>('dlg-fernscanner').close();
});
$<HTMLDialogElement>('dlg-fernscanner').addEventListener('cancel', (ev) => ev.preventDefault());

const dlgQr = $<HTMLDialogElement>('dlg-qr-lesen');
dlgQr.addEventListener('close', () => {
  leserStoppen();
  handyBeenden();
});
$('qrl-abbrechen').addEventListener('click', () => dlgQr.close());
$('qrl-uebernehmen').addEventListener('click', () => {
  const texte = [...gefunden.values()].map((s) => uebernehmen(alsHarke(s)));
  const kraefte = [...gefundeneKraefte.values()];
  dlgQr.close();
  if (texte.length) melden(texte.join(' '), 7000);
  if (kraefte.length) {
    try {
      kraefteWaehlen(kraefte);
    } catch (e) {
      fehler(e);
    }
  }
});

// ---------- Start ----------

function start(): void {
  const liste = speicher.alle();
  const gemerkt = localStorage.getItem(AKTIV_SCHLUESSEL);
  let u = liste.find((e) => e.id === gemerkt) ?? liste[0];
  if (!u) {
    u = speicher.leer();
    speicher.speichere(u);
  }
  laden(u.id);

  // Übergabe aus der Kräfteübersicht. Steuert sie einen schon offenen Tab erneut an, ändert sich nur der Teil hinter „#“.
  tabBereit();
  window.addEventListener('hashchange', () => location.hash === KRAEFTE_EMPFANG && kraefteEmpfangen());
  if (location.hash === KRAEFTE_EMPFANG) kraefteEmpfangen();

  // Handy als Scanner für einen PC: #scanner=…
  const scannerKennung = scannerKennungAusAdresse(location.hash);
  if (scannerKennung) scannerModus(scannerKennung);

  // Weitergabe per Link: #s=… (komplett) oder #q=… (Teil eines mehrteiligen QR-Codes)
  const hash = location.hash;
  if (/#[sq]=/.test(hash)) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const g = lesen(hash);
      if (g.art === 'stand') melden(uebernehmen(alsHarke(g.stand)), 7000);
      else if (g.art === 'kraefte') kraefteWaehlen([g.kraefte]);
      else {
        qrLesenOeffnen();
        teilAufnehmen(g.teil);
      }
    } catch (e) {
      fehler(e);
    }
  }
}

start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
}
