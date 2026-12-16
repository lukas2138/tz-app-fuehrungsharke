// Taktische Zeichen für Stellen, Einheiten und Personen (Quelle: github.com/jonas-koeritz/Taktische-Zeichen, umgewandelt mit werkzeug/zeichen.py).
// Die Zeichen liegen als reine Pfade vor; App (SVG, hier) und PDF (pdf.ts) zeichnen dieselben Daten.

import daten from './zeichen.json';

/** [Pfad aus M/L/C/Z, Füllung, Linienfarbe, Linienstärke, Ausschnitt (Pfad, Gerade-Ungerade-Regel)] – Farben #RRGGBB oder leer */
export type Form = [d: string, fuellung: string, linie: string, staerke: number, ausschnitt: string];

export interface Zeichen {
  id: string;
  /** Kategorie (Ordnername) */
  k: string;
  /** Anzeigename */
  n: string;
  /** sichtbarer Bereich x0, y0, x1, y1 in der Zeichenfläche 256 × 256 */
  b: [number, number, number, number];
  f: Form[];
}

export const ZEICHEN = daten as unknown as readonly Zeichen[];
const nachId = new Map(ZEICHEN.map((z) => [z.id, z]));
export const zeichen = (id: string): Zeichen | null => nachId.get(id) ?? null;

export const KATEGORIEN: readonly string[] = [...new Set(ZEICHEN.map((z) => z.k))];
export const kategorieName = (k: string): string => (k.includes('_') ? k.replace(/_/g, ' – ') : k === 'Führungsstellen' ? k : `${k} (allgemein)`);

let zaehler = 0;

/**
 * Zeichen als <svg>. `halb`: für die Harke – in der Breite nur der sichtbare Bereich, in der Höhe so viel über und unter der Achse
 * (siehe `halbeHoehe`), damit die Zeichen einer Zeile auf einer Linie stehen. Sonst die ganze quadratische Zeichenfläche.
 */
export function zeichenSvg(z: Zeichen, halb = 0, traeger = ''): string {
  const [x0, y0, x1, y1] = halb ? [z.b[0], ACHSE - halb, z.b[2], ACHSE + halb] : [0, 0, 256, 256];
  const formen = z.f
    .map(([d, fuellung, linie, staerke, ausschnitt]) => {
      const id = ausschnitt ? `zc${++zaehler}` : '';
      const clip = id ? `<clipPath id="${id}"><path d="${ausschnitt}" clip-rule="evenodd"/></clipPath>` : '';
      return `${clip}<path d="${d}" fill="${fuellung || 'none'}"${linie ? ` stroke="${linie}" stroke-width="${staerke}"` : ''}${id ? ` clip-path="url(#${id})"` : ''}/>`;
    })
    .join('');
  const t = mitTraeger(z) ? traeger.trim() : '';
  const text = t
    ? `<text x="${TRAEGER.r}" y="${TRAEGER.y}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${TRAEGER.g}">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" aria-hidden="true">${formen}${text}</svg>`;
}

/** Letzter Teil der Kennung, bei Führungsstellen die Abkürzung */
const kurz = (z: Zeichen): string => z.id.slice(z.k.length + 1);

/** In die Fahne einer Führungsstelle passt unten rechts der Träger, wie in der Vorlage */
export const mitTraeger = (z: Zeichen | null): boolean => z?.k === 'Führungsstellen';
/** Lage des Trägers in der Zeichenfläche: rechter Rand, Grundlinie, Schriftgröße */
export const TRAEGER = { r: 238, y: 183, g: 24 } as const;
export const TRAEGER_MAX = 8;

/** Mittelachse aller Zeichen in der Zeichenfläche; daran werden Zeichen einer Zeile und die Verbindungslinien ausgerichtet */
export const ACHSE = 128;
/** Platz über und unter der Achse, den die Zeichen einer Zeile brauchen */
export const halbeHoehe = (zeichen: readonly Zeichen[]): number => Math.max(64, ...zeichen.map((z) => Math.max(ACHSE - z.b[1], z.b[3] - ACHSE)));

/** Suche: alle Begriffe müssen in Name, Abkürzung oder Kategorie vorkommen; Treffer am Namensanfang zuerst. Mit Suchtext gilt die Kategorie nur als Vorrang. */
export function suchen(text: string, kategorie: string): Zeichen[] {
  const q = text.trim().toLowerCase();
  if (!q) return ZEICHEN.filter((z) => !kategorie || z.k === kategorie);
  const begriffe = q.split(/\s+/);
  const rang = (z: Zeichen): number => {
    const n = z.n.toLowerCase();
    return (n === q || kurz(z).toLowerCase() === q ? 0 : n.startsWith(q) ? 1 : 2) * 2 + (kategorie && z.k !== kategorie ? 1 : 0);
  };
  return ZEICHEN.filter((z) => {
    // die Kennung enthält bei Führungsstellen die Abkürzung, z. B. „UEAL“
    const heu = `${z.n} ${z.id.replace(/[_/]/g, ' ')}`.toLowerCase();
    return begriffe.every((b) => heu.includes(b));
  }).sort((a, b) => rang(a) - rang(b));
}
