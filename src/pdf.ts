// PDF nach der Vorlage „Führungsharke“ (DIN A4 hoch) mit pdf-lib – Vektoren und durchsuchbarer Text.
// Aus der Vorlage (Bild 647 × 622 px) stammen Zeichengröße, Einrückung, Verbindungslinien und die Spalte für Funk und Telefon rechts;
// die farbigen Kästen der Vorlage entfallen. Rahmen und Titelzeile mit Einsatz und Stand sind wie in der Kräfteübersicht.
// Die Daten werden als Datei „tz-fuehrungsharke.json“ eingebettet (siehe pdfdaten.ts).
// Eine leere Harke ergibt ein leeres Blatt mit Rahmen und Titel.

import {
  PDFDocument, PDFNumber, PDFOperator, PDFOperatorNames, StandardFonts, appendBezierCurve, clipEvenOdd, closePath, concatTransformationMatrix, endPath, fill,
  fillAndStroke, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb, setFillingRgbColor, setLineWidth, setStrokingRgbColor, stroke,
  type PDFFont, type PDFPage,
} from 'pdf-lib';
import { PDF_DATEN, dateiInhalt } from './codec';
import { alsHarke, angaben, staerkeSumme, staerkeTeile, zeilen, type StaerkeTeile } from './harke';
import { datenEinbetten } from './pdfdaten';
import type { Stand, Stelle } from './typen';
import { ACHSE, TRAEGER, mitTraeger, zeichen, type Zeichen } from './zeichen';
import { taktisch } from './zeit';

/** A4 hoch in pt */
export const SEITE = { b: 595.28, h: 841.89 };
/** Lage des äußeren Rahmens auf der Seite (pt, von oben links) */
const RAHMEN = { x: 28, y: 26, b: SEITE.b - 56, h: 780 };
const TITEL_U = 41;
/** Die Harke steht zwischen diesen Höhen, darunter die Summe der Stärken */
const OBEN = TITEL_U + 16;
const UNTEN = RAHMEN.h - 28;
const RAND = 14;
/** Maßstab wie in der Vorlage: ein Zeichen ist 87 von 647 px breit */
const MASSSTAB = 72 / 236;
/** Zeichen daneben sind in der Vorlage kleiner (73 zu 92 px) */
const NEBEN = 0.8;
const EINZUG = 35;
const ABSTAND = 12;
/** Textspalte: beginnt in der Vorlage bei 55 % der Breite */
const TEXT_X = RAHMEN.b * 0.55;
const TEXT_MIN = 150;
/** Verkleinerungen, mit denen die Harke möglichst auf ein Blatt gebracht wird */
const STUFEN = [1, 0.92, 0.84, 0.76, 0.68];

const SCHWARZ = rgb(0, 0, 0);
const DUNKELGRAU = rgb(0.35, 0.35, 0.35);

interface Schriften {
  n: PDFFont;
  b: PDFFont;
  zeichen: Set<number>;
}

/** Breite eines Pfeils im Verhältnis zur Schriftgröße; die Standardschrift hat keine, deshalb werden sie gezeichnet */
const PFEIL_B = 0.6;
const stuecke = (t: string): string[] => t.split(/([↑↓])/).filter(Boolean);
const istPfeil = (t: string): boolean => t === '↑' || t === '↓';

const ERSATZ: Record<string, string> = { '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '✓': 'v', '…': '...', '\t': '  ' };

/** Ersetzt Zeichen, die die PDF-Standardschrift nicht kennt (z. B. Emojis). */
function bereinigen(s: Schriften, text: string): string {
  let aus = '';
  for (const z of text.normalize('NFC')) {
    const cp = z.codePointAt(0) ?? 63;
    if (s.zeichen.has(cp)) aus += z;
    else aus += ERSATZ[z] ?? (cp < 32 ? '' : '?');
  }
  return aus;
}

function textBreite(s: Schriften, t: string, groesse: number, fett: boolean): number {
  return stuecke(t).reduce((b, x) => b + (istPfeil(x) ? groesse * PFEIL_B : (fett ? s.b : s.n).widthOfTextAtSize(bereinigen(s, x), groesse)), 0);
}

export type Messen = (text: string, groesse: number) => number;

/** Bricht Text in Zeilen der Breite `breite` um; Zeilenumbrüche im Text bleiben erhalten, überlange Wörter werden geteilt. */
export function umbrechen(text: string, breite: number, messen: Messen, groesse: number): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.replace(/\r\n?/g, '\n').split('\n')) {
    let zeile = '';
    for (const wort of absatz.split(/ +/)) {
      const kandidat = zeile ? zeile + ' ' + wort : wort;
      if (messen(kandidat, groesse) <= breite) {
        zeile = kandidat;
        continue;
      }
      if (zeile) zeilen.push(zeile);
      zeile = '';
      let rest = wort;
      while (messen(rest, groesse) > breite) {
        let n = rest.length - 1;
        while (n > 1 && messen(rest.slice(0, n), groesse) > breite) n--;
        // möglichst hinter Binde- oder Schrägstrich trennen
        const strich = Math.max(rest.lastIndexOf('-', n - 1), rest.lastIndexOf('/', n - 1)) + 1;
        if (strich > 1) n = strich;
        zeilen.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      zeile = rest;
    }
    zeilen.push(zeile);
  }
  while (zeilen.length && !zeilen.at(-1)?.trim()) zeilen.pop();
  return zeilen;
}

/** Pfad aus M, L, C, Z (absolute Koordinaten) → PDF-Befehle */
function pfad(d: string): PDFOperator[] {
  return [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, art, werte]) => {
    const [a = 0, b = 0, c = 0, e = 0, f = 0, g = 0] = (werte ?? '').trim().split(/\s+/).map(Number);
    return art === 'M' ? moveTo(a, b) : art === 'L' ? lineTo(a, b) : art === 'C' ? appendBezierCurve(a, b, c, e, f, g) : closePath();
  });
}

const farbwerte = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Zeichnet in pt, gemessen von der oberen linken Ecke des äußeren Rahmens. */
class Zeichner {
  constructor(
    readonly page: PDFPage,
    readonly s: Schriften
  ) {}

  private x(x: number): number {
    return RAHMEN.x + x;
  }
  private y(y: number): number {
    return SEITE.h - RAHMEN.y - y;
  }

  text(t: string, x: number, y: number, groesse: number, fett = false, farbe = SCHWARZ): void {
    for (const teil of stuecke(t)) {
      if (istPfeil(teil)) this.pfeil(x + (groesse * PFEIL_B) / 2, y, groesse, teil === '↑', farbe);
      else {
        const b = bereinigen(this.s, teil);
        if (b) this.page.drawText(b, { x: this.x(x), y: this.y(y), size: groesse, font: fett ? this.s.b : this.s.n, color: farbe });
      }
      x += this.breite(teil, groesse, fett);
    }
  }

  private pfeil(x: number, y: number, g: number, hoch: boolean, farbe: ReturnType<typeof rgb>): void {
    const spitze = this.y(y - (hoch ? g * 0.74 : 0));
    const r = hoch ? -1 : 1;
    this.page.drawLine({ start: { x: this.x(x), y: spitze }, end: { x: this.x(x), y: spitze + r * g * 0.74 }, thickness: g * 0.11, color: farbe });
    for (const seite of [-1, 1]) {
      this.page.drawLine({ start: { x: this.x(x), y: spitze }, end: { x: this.x(x + seite * g * 0.19), y: spitze + r * g * 0.27 }, thickness: g * 0.11, color: farbe });
    }
  }

  breite(t: string, groesse: number, fett = false): number {
    return textBreite(this.s, t, groesse, fett);
  }

  textRechts(t: string, xr: number, y: number, groesse: number, fett = false, farbe = SCHWARZ): void {
    this.text(t, xr - this.breite(t, groesse, fett), y, groesse, fett, farbe);
  }

  /** Größte Schrift bis `groesse`, mit der der Text in die Breite passt */
  passend(t: string, maxBreite: number, groesse: number, kleinste: number, fett: boolean): number {
    let g = groesse;
    while (g > kleinste && this.breite(t, g, fett) > maxBreite) g -= 0.25;
    return g;
  }

  /** Kürzt mit „...“, wenn der Text auch in kleinster Schrift nicht passt */
  gekuerzt(t: string, maxBreite: number, groesse: number, fett: boolean): string {
    if (this.breite(t, groesse, fett) <= maxBreite) return t;
    const z = [...t];
    while (z.length && this.breite(z.join('') + '...', groesse, fett) > maxBreite) z.pop();
    return z.join('') + '...';
  }

  rahmen(x: number, y: number, r: number, u: number, staerke: number): void {
    this.page.drawRectangle({ x: this.x(x), y: this.y(u), width: r - x, height: u - y, borderColor: SCHWARZ, borderWidth: staerke });
  }

  linie(x1: number, y1: number, x2: number, y2: number, staerke: number): void {
    this.page.drawLine({ start: { x: this.x(x1), y: this.y(y1) }, end: { x: this.x(x2), y: this.y(y2) }, thickness: staerke, color: SCHWARZ });
  }

  /** Taktisches Zeichen: linker Rand des sichtbaren Bereichs bei x, Achse bei y, `m` = pt je Einheit der Zeichenfläche */
  zeichen(t: Zeichen, x: number, y: number, m: number, traeger = ''): void {
    const ops: PDFOperator[] = [
      pushGraphicsState(),
      concatTransformationMatrix(m, 0, 0, -m, this.x(x) - t.b[0] * m, this.y(y) + ACHSE * m),
      // wie in SVG
      PDFOperator.of(PDFOperatorNames.SetLineMiterLimit, [PDFNumber.of(4)]),
    ];
    for (const [d, fuellung, linie, staerke, ausschnitt] of t.f) {
      ops.push(pushGraphicsState());
      if (ausschnitt) ops.push(...pfad(ausschnitt), clipEvenOdd(), endPath());
      if (fuellung) ops.push(setFillingRgbColor(...farbwerte(fuellung)));
      if (linie) ops.push(setStrokingRgbColor(...farbwerte(linie)), setLineWidth(staerke));
      ops.push(...pfad(d), fuellung && linie ? fillAndStroke() : fuellung ? fill() : stroke(), popGraphicsState());
    }
    this.page.pushOperators(...ops, popGraphicsState());
    if (traeger.trim() && mitTraeger(t)) this.textRechts(traeger.trim(), x + (TRAEGER.r - t.b[0]) * m, y + (TRAEGER.y - ACHSE) * m, TRAEGER.g * m, true);
  }
}

interface TextZeile {
  t: string;
  groesse: number;
  hoehe: number;
  fett: boolean;
  grau: boolean;
}

/** Eine Stelle mit ihrer Lage: alles in pt, `oben`/`unten` von der Achse der Zeichen aus */
interface Block {
  s: Stelle;
  x: number;
  haupt: Zeichen | null;
  neben: Zeichen[];
  staerke: StaerkeTeile | null;
  text: TextZeile[];
  textX: number;
  oben: number;
  unten: number;
  /** Unterkante des Hauptzeichens ab Achse – dort beginnt die Linie zu den unterstellten Stellen */
  fuss: number;
  blatt: number;
  /** Höhe der Achse auf dem Blatt */
  y: number;
}

interface Anordnung {
  bloecke: Block[];
  blaetter: number;
  /** Verkleinerung */
  k: number;
}

const LUECKE = 8;

/** Ordnet die Harke in der Verkleinerung `k` an und verteilt sie auf Blätter (mindestens eines). */
function anordnen(s: Schriften, stellen: Stelle[], k: number): Anordnung {
  const m = MASSSTAB * k;
  const reihe = zeilen(stellen);
  const breiteVon = (z: Zeichen, f = 1): number => (z.b[2] - z.b[0]) * m * f;
  const zeichenVon = reihe.map(({ s: x }) => ({ haupt: zeichen(x.z), neben: x.zusatz.map(zeichen).filter((z): z is Zeichen => !!z) }));
  const breiten = zeichenVon.map(({ haupt, neben }) => (haupt ? breiteVon(haupt) : 0) + neben.reduce((b, z) => b + LUECKE * k + breiteVon(z, NEBEN), 0));
  // Sehr tiefe Harken enger einrücken, damit rechts Platz für den Text bleibt
  const platz = RAHMEN.b - 2 * RAND - TEXT_MIN - LUECKE;
  const einzug = Math.max(4, Math.min(EINZUG * k, ...reihe.map(({ ebene }, i) => (ebene ? (platz - (breiten[i] ?? 0)) / ebene : Infinity))));
  let blatt = 0;
  let y = OBEN;
  const bloecke = reihe.map(({ s: x, ebene }, i): Block => {
    const { haupt, neben } = zeichenVon[i] as (typeof zeichenVon)[number];
    const links = RAND + ebene * einzug;
    const rechts = links + (breiten[i] ?? 0);
    // Ohne Zeichen steht der Text an dessen Stelle
    const textX = haupt || neben.length ? Math.min(Math.max(TEXT_X, rechts + LUECKE), RAHMEN.b - RAND - TEXT_MIN) : links;
    const breite = RAHMEN.b - RAND - textX;
    const text: TextZeile[] = [];
    const dazu = (t: string, groesse: number, hoehe: number, fett = false, grau = false): void => {
      if (!t.trim()) return;
      for (const z of umbrechen(t.trim(), breite, (w, g) => textBreite(s, w, g, fett), groesse * k)) text.push({ t: z, groesse: groesse * k, hoehe: hoehe * k, fett, grau });
    };
    dazu(x.name, 10.5, 12, true);
    for (const a of angaben(x)) dazu(a, 9.5, 11.5);
    dazu(x.bemerkung, 8.5, 10, false, true);
    const staerke = staerkeTeile(x.st);
    const alle = [...(haupt ? [[haupt, 1] as const] : []), ...neben.map((z) => [z, NEBEN] as const)];
    const textH = text.reduce((h, t) => h + t.hoehe, 0) + (staerke ? 12 * k : 0);
    const oben = Math.max(textH / 2, ...alle.map(([z, f]) => (ACHSE - z.b[1]) * m * f));
    const fuss = haupt ? (haupt.b[3] - ACHSE) * m : textH / 2;
    const unten = Math.max(textH / 2, fuss, ...alle.map(([z, f]) => (z.b[3] - ACHSE) * m * f));
    if (y > OBEN && y + oben + unten > UNTEN) {
      blatt++;
      y = OBEN;
    }
    const b: Block = { s: x, x: links, haupt, neben, staerke, text, textX, oben, unten, fuss, blatt, y: y + oben };
    y += oben + unten + ABSTAND * k;
    return b;
  });
  return { bloecke, blaetter: blatt + 1, k };
}

/** Größte Verkleinerungsstufe, mit der alles auf ein Blatt passt; sonst volle Größe auf mehreren Blättern */
function bestens(s: Schriften, stellen: Stelle[]): Anordnung {
  const voll = anordnen(s, stellen, 1);
  if (voll.blaetter === 1) return voll;
  for (const k of STUFEN.slice(1)) {
    const a = anordnen(s, stellen, k);
    if (a.blaetter === 1) return a;
  }
  return voll;
}

/** Stärke ab x, die Gesamtstärke unterstrichen */
function staerkeZeichnen(z: Zeichner, st: StaerkeTeile, x: number, y: number, g: number, vor = ''): void {
  const unter = x + z.breite(vor + st.vorn, g, true);
  z.text(vor + st.vorn, x, y, g, true);
  z.text(st.gesamt, unter, y, g, true);
  z.linie(unter, y + 1.6, unter + z.breite(st.gesamt, g, true), y + 1.6, 0.7);
}

function eintrag(z: Zeichner, b: Block, k: number): void {
  const m = MASSSTAB * k;
  let x = b.x;
  if (b.haupt) {
    z.zeichen(b.haupt, x, b.y, m, b.s.traeger);
    x += (b.haupt.b[2] - b.haupt.b[0]) * m;
  }
  for (const n of b.neben) {
    x += LUECKE * k;
    z.zeichen(n, x, b.y, m * NEBEN);
    x += (n.b[2] - n.b[0]) * m * NEBEN;
  }
  let y = b.y - (b.text.reduce((h, t) => h + t.hoehe, 0) + (b.staerke ? 12 * k : 0)) / 2;
  // die Stärke steht unter der Bezeichnung
  const nachName = b.text.findIndex((t) => !t.fett);
  const staerke = (): void => {
    if (!b.staerke) return;
    y += 12 * k;
    staerkeZeichnen(z, b.staerke, b.textX, y - 3 * k, 9.5 * k);
  };
  b.text.forEach((t, i) => {
    if (i === nachName) staerke();
    y += t.hoehe;
    z.text(t.t, b.textX, y - 2.8 * k, t.groesse, t.fett, t.grau ? DUNKELGRAU : SCHWARZ);
  });
  if (nachName < 0) staerke();
}

/** Verbindungslinien der Vorlage: unter dem Zeichen nach unten, zu jeder unterstellten Stelle waagerecht nach rechts – auch über Blätter hinweg */
function verbindungen(seiten: Zeichner[], { bloecke, k }: Anordnung): void {
  for (const b of bloecke) {
    const kinder = bloecke.filter((x) => x.s.ueber === b.s.id);
    const letztes = kinder.at(-1);
    if (!letztes) continue;
    const x = b.x + Math.min(14 * k, (letztes.x - b.x) / 2);
    for (let i = b.blatt; i <= letztes.blatt; i++) {
      seiten[i]?.linie(x, i === b.blatt ? b.y + b.fuss + 1.5 : TITEL_U + 1, x, i === letztes.blatt ? letztes.y : UNTEN, LINIE);
    }
    for (const c of kinder) seiten[c.blatt]?.linie(x - LINIE / 2, c.y, c.x - 4 * k, c.y, LINIE);
  }
}
const LINIE = 0.9;

/** Rahmen und Titelzeile, wie in der Kräfteübersicht */
function vordruck(z: Zeichner, s: Stand, leer: boolean, jetzt: Date): void {
  z.rahmen(0, 0, RAHMEN.b, RAHMEN.h, 2.4);
  z.linie(0, TITEL_U, RAHMEN.b, TITEL_U, 2.4);
  z.text('Führungsharke', 11, TITEL_U - 14, 22, true);
  if (leer) return;
  const rechts = RAHMEN.b - 9;
  const platz = rechts - 11 - z.breite('Führungsharke', 22, true) - 16;
  const einsatz = s.einsatz.trim();
  if (einsatz) {
    const g = z.passend(einsatz, platz, 12, 8, true);
    z.textRechts(z.gekuerzt(einsatz, platz, g, true), rechts, 18, g, true);
  }
  z.textRechts(s.h ? `Stand ${s.nr}: ${taktisch(s.zeit)}` : `Arbeitsstand: ${taktisch(jetzt)}`, rechts, TITEL_U - 9, 10);
}

export interface PdfErgebnis {
  bytes: Uint8Array;
  blaetter: number;
}

async function schriftenEinbetten(doc: PDFDocument): Promise<Schriften> {
  const [n, b] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
  return { n, b, zeichen: new Set(n.getCharacterSet()) };
}

/** `ersatzZeit`: Zeitangabe der Datei, solange der Stand nicht festgeschrieben ist; `jetzt`: steht beim Arbeitsstand rechts oben */
export async function pdfErzeugen(s: Stand, ersatzZeit = new Date().toISOString(), jetzt = new Date()): Promise<PdfErgebnis> {
  const doc = await PDFDocument.create();
  const schriften = await schriftenEinbetten(doc);
  const leer = !s.stellen.length && !s.einsatz.trim();
  const plan = bestens(schriften, s.stellen);
  const { blaetter } = plan;
  const seiten = Array.from({ length: blaetter }, () => new Zeichner(doc.addPage([SEITE.b, SEITE.h]), schriften));
  for (const z of seiten) vordruck(z, s, leer, jetzt);
  verbindungen(seiten, plan);
  for (const b of plan.bloecke) eintrag(seiten[b.blatt] as Zeichner, b, plan.k);

  for (const [i, z] of seiten.entries()) {
    const summe = i === blaetter - 1 ? staerkeSumme(s.stellen) : null;
    if (summe) {
      z.linie(0, RAHMEN.h - 20, RAHMEN.b, RAHMEN.h - 20, 0.8);
      staerkeZeichnen(z, summe, RAND, RAHMEN.h - 6.5, 10.5, 'Stärke gesamt: ');
    }
    // Zeile unter dem Rahmen
    const unten = RAHMEN.h + 12;
    if (s.h) z.text(`Prüfsumme ${s.h.slice(0, 16)}`, 0, unten, 6.5, false, DUNKELGRAU);
    else if (!leer) z.text('ARBEITSSTAND – nicht fertiggestellt', 0, unten, 6.5, false, DUNKELGRAU);
    if (blaetter > 1) z.textRechts(`Blatt ${i + 1} von ${blaetter}`, RAHMEN.b, unten, 7.5, true);
  }

  // feste Zeitangaben → gleicher Stand ergibt dieselbe Datei
  const zeit = new Date(s.zeit || ersatzZeit);
  doc.setTitle(`Führungsharke ${s.einsatz}`.trim());
  if (s.h) doc.setSubject(`Stand ${s.nr}: ${taktisch(s.zeit)}`);
  doc.setCreator('TZ-App Führungsharke');
  doc.setProducer('TZ-App Führungsharke (pdf-lib)');
  doc.setCreationDate(zeit);
  doc.setModificationDate(zeit);
  await datenEinbetten(doc, dateiInhalt([alsHarke(s, zeit.toISOString())], zeit), zeit, PDF_DATEN);
  return { bytes: await doc.save(), blaetter };
}

/** Dateiname, z. B. „Fuehrungsharke_Hochwasser_Stand2_161030DEZ26.pdf“ */
export function dateiName(s: Stand, endung: string, jetzt = new Date()): string {
  const einsatz = s.einsatz.trim() ? `_${s.einsatz.trim().slice(0, 40)}` : '';
  const stand = s.h ? `_Stand${s.nr}_${taktisch(s.zeit)}` : `_Arbeitsstand_${taktisch(jetzt)}`;
  return `Fuehrungsharke${einsatz}${stand}`.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + endung;
}
