import { describe, expect, it } from 'vitest';
import { PDF_DATEN, TeileSammler, dateiInhalt, dateiLesen, lesen, linkFuer, qrInhalte } from '../src/codec';
import { alsHarke, arbeitsstand, ast, entfernen, fertigstellen, funkText, nachbar, passenderStand, pruefen, setzen, staerkeSumme, staerkeTeile, verschieben, zeilen, zusammenfuehren } from '../src/harke';
import { kraefteHerkunftErlaubt, tabWaehlen } from '../src/kanal';
import { abgleich, kraefteAusDatei, kraefteUebernehmen, type KraefteEinheit } from '../src/kraefte';
import { SEITE, dateiName, pdfErzeugen, umbrechen } from '../src/pdf';
import { datenAuslesen } from '../src/pdfdaten';
import { normalisieren, ordnen, type Harke, type Stand, type Stelle } from '../src/typen';
import { KATEGORIEN, ZEICHEN, halbeHoehe, mitTraeger, suchen, zeichen, zeichenSvg } from '../src/zeichen';

const T = (hm: string): string => `2026-12-16T${hm}:00.000Z`;

function stelle(id: string, ueber = '', teil: Partial<Stelle> = {}): Stelle {
  return { id, ueber, z: 'THW_Einheiten/Bergungsgruppe', traeger: '', zusatz: [], name: id, st: ['', '', ''], ruf: '', funk: 'k', kanal: '', hoch: '', runter: '', betrieb: ['', '', ''], mobil: '', herkunft: '', bemerkung: '', ...teil };
}
/** Harke der Vorlage */
const vorlage = (): Stelle[] => [
  stelle('el', '', { z: 'Führungsstellen/EL', traeger: 'FW', zusatz: ['THW_Personen/Fachberater'], name: 'Einsatzleitung' }),
  stelle('eal', 'el', { z: 'Führungsstellen/EAL', traeger: 'FW', zusatz: ['THW_Personen/Fachberater'], ruf: 'Florian Kirchplatz 11', kanal: '462 UG', hoch: '', runter: '31 WU', mobil: '0152 / 123 45 67' }),
  stelle('ueal', 'eal', { z: 'Führungsstellen/UEAL', traeger: 'THW', kanal: '462', hoch: '31', runter: '55', betrieb: ['GU', 'WU', 'WU'] }),
  stelle('tz', 'ueal', { z: 'THW_Einheiten/Technischer_Zug', zusatz: ['THW_Einheiten/Zugtrupp'], st: ['1', '3', '18'] }),
  stelle('b1', 'tz'),
  stelle('b2', 'tz'),
  stelle('i', 'tz', { z: 'THW_Einheiten/FGr_Infrastruktur', funk: 'r', kanal: '1', runter: '608', betrieb: ['TMO', '', 'DMO'], bemerkung: 'Zeile 1\nZeile 2' }),
];
const neu = (teil: Partial<Harke> = {}): Harke => ({ id: 'u1', einsatz: 'Hochwasser', stellen: vorlage(), staende: [], erstellt: T('08:00'), ...teil });
const klon = <X>(x: X): X => structuredClone(x);
const ids = (l: Stelle[]): string => l.map((s) => s.id).join(' ');

describe('Harke', () => {
  it('ordnet: übergeordnete zuerst, Fehlendes und Kreise auf die oberste Ebene', () => {
    expect(ids(ordnen([stelle('c', 'b'), stelle('b', 'a'), stelle('a'), stelle('d', 'a')]))).toBe('a b c d');
    expect(ordnen([stelle('a', 'fehlt')])[0]?.ueber).toBe('');
    const kreis = ordnen([stelle('a', 'b'), stelle('b', 'a'), stelle('selbst', 'selbst'), stelle('a')]);
    expect(kreis.map((s) => [s.id, s.ueber])).toEqual([['a', ''], ['b', 'a'], ['selbst', '']]);
    expect(zeilen(vorlage()).map((z) => z.ebene)).toEqual([0, 1, 2, 3, 4, 4, 4]);
  });
  it('setzt, verschiebt und hängt um', () => {
    let l = vorlage();
    l = setzen(l, stelle('b2', 'tz', { name: 'geändert' }));
    expect(ids(l)).toBe('el eal ueal tz b1 b2 i');
    l = verschieben(l, 'b1', 1);
    expect(ids(l)).toBe('el eal ueal tz b2 b1 i');
    expect(nachbar(l, 'b2', -1)).toBeNull();
    expect(verschieben(l, 'b2', -1)).toBe(l);
    l = setzen(l, { ...(l.find((s) => s.id === 'b2') as Stelle), ueber: 'ueal' });
    expect(ids(l)).toBe('el eal ueal tz b1 i b2');
    // mit den Unterstellten verschieben
    expect(ids(verschieben(l, 'b2', -1))).toBe('el eal ueal b2 tz b1 i');
    // nie unter sich selbst oder eine unterstellte Stelle
    expect(setzen(l, { ...(l.find((s) => s.id === 'eal') as Stelle), ueber: 'tz' }).find((s) => s.id === 'eal')?.ueber).toBe('el');
    expect([...ast(l, 'tz')]).toEqual(['tz', 'b1', 'i']);
  });
  it('Entfernen rückt die unterstellten auf', () => {
    const l = entfernen(vorlage(), 'tz');
    expect(ids(l)).toBe('el eal ueal b1 b2 i');
    expect(zeilen(l).map((z) => z.ebene)).toEqual([0, 1, 2, 3, 3, 3]);
  });
  it('Stärke und Funk', () => {
    expect(staerkeTeile(['', '', ''])).toBeNull();
    expect(staerkeSumme([stelle('a')])).toBeNull();
    expect(staerkeSumme([stelle('a', '', { st: ['1', '', '8'] }), stelle('b', 'a', { st: ['0', '2', '7'] })])).toEqual({ vorn: '1/2/15=', gesamt: '18' });
    expect(funkText(stelle('a', '', { kanal: '462 UG', hoch: '31 WU', runter: '55 WU' }))).toBe('Kanal 462 UG / ↑31 WU / ↓55 WU');
    expect(funkText(stelle('a', '', { funk: 'r', hoch: 'TMO 1' }))).toBe('Rufgruppe ↑TMO 1');
    expect(funkText(stelle('a', '', { funk: 'r' }))).toBe('');
    expect(funkText(stelle('a', '', { kanal: '462', hoch: '31', runter: '55', betrieb: ['GU', 'WO', 'W'] }))).toBe('Kanal 462 G/U / ↑31 W/O / ↓55 W');
    expect(funkText(stelle('a', '', { funk: 'r', kanal: '1', hoch: '', runter: '608', betrieb: ['TMO', '', 'DMO'] }))).toBe('Rufgruppe TMO 1 / ↓DMO 608');
  });
  it('Betriebsart muss zur Funkart passen', () => {
    const b = (funk: string, betrieb: unknown): unknown => normalisieren({ id: 'x', stellen: [{ id: 'a', funk, betrieb }] })?.stellen[0]?.betrieb;
    expect(b('k', ['GO', 'TMO', 'XU'])).toEqual(['GO', '', '']);
    expect(b('r', ['GO', 'TMO', 'DMO'])).toEqual(['', 'TMO', 'DMO']);
    expect(b('k', undefined)).toEqual(['', '', '']);
  });
});

/** erzeugt mit der Fassung vor Issue #5 */
const ALTER_LINK =
  'https://fuehrungsharke.tz-lehrte.de/#s=bcwxDsIwDADAr1SeIxEnaWi7MQALa8VQdUialAxRBtJ0APEzNj6G6Yxl2SfL9hNW6JBBgQ5MXIBBIiF1T_2wTR6kUMTKyYHM58b5Vhvn9saIqZ4nrCWFNUpwzXVjiVZI8fPEncJWayu9pcMaUdGbDN0wgAHGGZw-73Av6Zbz4mP0aXe80MZW_qbSourPBInVtYdxfH0B';

describe('Stände', () => {
  it('Fertigstellen schreibt fest, der Arbeitsstand bleibt änderbar', async () => {
    const u = neu();
    const s = await fertigstellen(u, '', new Date('2026-12-16T09:00:30Z'));
    expect(s).toMatchObject({ nr: '1', zeit: T('09:00') });
    expect((await pruefen(s)).ok).toBe(true);
    expect(passenderStand(u)).toEqual(s);
    u.stellen = entfernen(u.stellen, 'b1');
    expect(passenderStand(u)).toBeNull();
    expect(s.stellen).toHaveLength(7);
    expect((await fertigstellen(u, T('10:00'))).nr).toBe('2');
    await expect(fertigstellen(neu({ stellen: [] }))).rejects.toThrow('mindestens eine');
  });
  it('Stände aus der Zeit vor der Betriebsart bleiben gültig', async () => {
    const alt = ALTER_LINK;
    const g = lesen(alt);
    if (g.art !== 'stand') throw new Error('kein Stand');
    expect(g.stand.stellen[0]).toMatchObject({ kanal: '462 UG', betrieb: ['', '', ''] });
    expect((await pruefen(g.stand)).ok).toBe(true);
  });
  it('erkennt Veränderungen an jeder Angabe', async () => {
    const s = await fertigstellen(neu(), T('09:00'));
    for (const f of ['harke', 'nr', 'einsatz', 'zeit'] as const) expect((await pruefen({ ...s, [f]: s[f] + 'x' })).ok, f).toBe(false);
    for (const f of Object.keys(s.stellen[0] as Stelle) as (keyof Stelle)[]) {
      const k = klon(s);
      const x = k.stellen[0] as unknown as Record<string, unknown>;
      x[f] = Array.isArray(x[f]) ? ['9'] : `${String(x[f])}x`;
      expect((await pruefen(k)).ok, f).toBe(false);
    }
  });
});

describe('Zusammenführen', () => {
  it('neu, gleich, neuerer Stand; ungesicherte Änderungen bleiben', async () => {
    const u = neu();
    const s1 = await fertigstellen(u, T('09:00'));
    expect(zusammenfuehren(null, alsHarke(s1)).art).toBe('neu');
    expect(zusammenfuehren(alsHarke(s1), alsHarke(s1)).art).toBe('gleich');
    const u2 = klon(u);
    u2.stellen.push(stelle('neu', 'el'));
    u2.stellen = ordnen(u2.stellen);
    const s2 = await fertigstellen(u2, T('10:00'));
    const r = zusammenfuehren(alsHarke(s1), alsHarke(s2));
    expect(r.art).toBe('uebernommen');
    expect(r.harke.stellen).toEqual(s2.stellen);
    expect(r.harke.staende).toEqual([s1, s2]);
    expect(zusammenfuehren(r.harke, alsHarke(s1)).art).toBe('gleich');
    const eigene = alsHarke(s1);
    eigene.stellen = [stelle('eigene')];
    const b = zusammenfuehren(eigene, alsHarke(s2));
    expect(b.art).toBe('behalten');
    expect(ids(b.harke.stellen)).toBe('eigene');
    expect(b.harke.staende).toHaveLength(2);
  });
});

describe('Weitergabe', () => {
  it('Link und QR-Code enthalten den ganzen Stand', async () => {
    const s = await fertigstellen(neu(), T('09:00'));
    const link = linkFuer(s);
    expect(link.startsWith('https://fuehrungsharke.tz-lehrte.de/#s=')).toBe(true);
    for (const t of [link, qrInhalte(s)[0] ?? '']) expect(lesen(t)).toEqual({ art: 'stand', stand: s });
  });
  it('große Harken auf mehrere QR-Codes', async () => {
    const stellen = ordnen(ZEICHEN.slice(0, 80).map((z, i) => stelle(`k${(i * 7919) % 99991}`, i ? `k${(Math.floor(i / 3) * 7919) % 99991}` : '', { z: z.id, name: z.n, ruf: `Heros ${(i * 31) % 97}/${i}`, kanal: `${(i * 53) % 510}` })));
    const s = await fertigstellen(neu({ stellen }), T('09:00'));
    const qr = qrInhalte(s);
    expect(qr.length).toBeGreaterThan(1);
    const sammler = new TeileSammler();
    let fertig: Stand | undefined;
    for (const c of [...qr].reverse()) {
      const g = lesen(c);
      const r = g.art === 'teil' ? sammler.hinzu(g.teil).inhalt : undefined;
      if (r?.art === 'stand') fertig = r.stand;
    }
    expect(fertig).toEqual(s);
  });
  it('Datei', async () => {
    const u = neu();
    await fertigstellen(u, T('09:00'));
    expect(dateiLesen(dateiInhalt([{ ...u, eingelesen: true }]))[0]).toEqual(u);
    expect(() => dateiLesen('{}')).toThrow('Keine Datei');
  });
});

const KRAEFTE_LINK =
  'https://kraefteuebersicht.tz-lehrte.de/#s=ZZDBasMwDIZfpegcWOI0iZdjYNDDYDuMDRbCUGTFLqNeSOIONvbuk9PD1hYs9PPL-mTrG45QZwkEqCFkkIAXETNL3n2Q-8R55kmMLzFcUMdUtBO9JY19SbdVqbDQA20LQpMaU6qMi6wnlXKOg-Eh1zkaTRVhqnpmUjykqLRg3qFuW8A4DiWedi9vd3vveL-wv3kNdpnCOErhn5QXhFLy6cTOGEri4Xlzz25aGLqkhT5ahytow5MN3s424ljKzeav75Iefxox1Rk9gcdwGNmvYyhfV7Veb9DadVMnStf9_AI';

describe('Übernahme aus der Kräfteübersicht', () => {
  const e = (id: string, teil: Partial<KraefteEinheit> = {}): KraefteEinheit => ({ id, z: 'THW_Einheiten/Zugtrupp', name: 'Zugtrupp', st: ['1', '1', '2'], herkunft: 'OV Lehrte', bemerkung: '', spalte: 'e', ...teil });

  it('liest einen Link, den die App „Kräfteübersicht“ erzeugt hat', () => {
    // erzeugt mit linkFuer() aus tz-app-kraefteuebersicht (Stand 754e7c6): Hochwasser, drei Einheiten
    const g = lesen(KRAEFTE_LINK);
    expect(g).toEqual({
      art: 'kraefte',
      kraefte: {
        einsatz: 'Hochwasser',
        einheiten: [
          e('a1', { spalte: 'a' }),
          e('b2', { z: 'THW_Einheiten/Bergungsgruppe', name: 'B OV Lehrte', st: ['0', '2', '7'], bemerkung: 'Pumpen', spalte: 'm' }),
          e('c3', { z: '', name: 'Bagger', st: ['', '', ''], herkunft: '' }),
        ],
      },
    });
  });
  it('liest deren Datei, lehnt andere ab', () => {
    const datei = JSON.stringify({ format: 'tz-kraefteuebersicht', version: 1, uebersichten: [{ id: 'x', einsatz: 'Sturm', einheiten: [{ ...e('a'), za: T('08:00') }, { name: 'ohne Kennung' }] }] });
    expect(kraefteAusDatei(datei)).toEqual([{ einsatz: 'Sturm', einheiten: [e('a')] }]);
    expect(kraefteAusDatei(dateiInhalt([neu()]))).toBeNull();
    expect(kraefteAusDatei('quatsch')).toBeNull();
  });
  it('ordnet neue ein; bei vorhandenen bleiben Platz, weitere Zeichen und Funk', () => {
    const leer = (): Stelle => stelle('leer');
    let l = kraefteUebernehmen(vorlage(), [e('n1'), e('n2')], 'ueal', leer);
    expect(ids(l)).toBe('el eal ueal tz b1 b2 i n1 n2');
    expect(l.at(-1)).toMatchObject({ name: 'Zugtrupp', st: ['1', '1', '2'], herkunft: 'OV Lehrte', ueber: 'ueal' });
    expect(l.at(-1)).not.toHaveProperty('spalte');
    expect([abgleich(l, e('n1')), abgleich(l, e('tz')), abgleich(l, e('neu'))]).toEqual(['gleich', 'anders', 'neu']);
    l = kraefteUebernehmen(l, [e('tz', { name: 'TZ Lehrte' })], '', leer);
    expect(l.find((s) => s.id === 'tz')).toMatchObject({ name: 'TZ Lehrte', ueber: 'ueal', zusatz: ['THW_Einheiten/Zugtrupp'] });
  });
  it('nimmt nur Übergaben der Kräfteübersicht an, im zuletzt genutzten Tab', () => {
    expect(kraefteHerkunftErlaubt('https://kraefteuebersicht.tz-lehrte.de')).toBe(true);
    for (const o of ['https://example.org', 'http://kraefteuebersicht.tz-lehrte.de', 'https://x.lukas2138.github.io', 'null']) expect(kraefteHerkunftErlaubt(o), o).toBe(false);
    const tab = (t: string, aktiv: number, sichtbar = false) => ({ tab: t, einsatz: '', aktiv, sichtbar });
    expect(tabWaehlen([tab('a', 1), tab('b', 5), tab('c', 3)])?.tab).toBe('b');
    expect(tabWaehlen([tab('a', 1, true), tab('b', 5)])?.tab).toBe('a');
  });
});

describe('PDF', () => {
  it('ist A4 hoch, enthält die Daten und ist reproduzierbar', async () => {
    const s = await fertigstellen(neu(), T('09:00'));
    const a = await pdfErzeugen(s);
    expect(a.blaetter).toBe(1);
    expect([SEITE.b, SEITE.h]).toEqual([595.28, 841.89]);
    expect(dateiLesen((await datenAuslesen(a.bytes, PDF_DATEN)) ?? '')[0]?.staende).toEqual([s]);
    expect(Buffer.from((await pdfErzeugen(s)).bytes).equals(Buffer.from(a.bytes))).toBe(true);
  });
  it('leeres Blatt, sehr tiefe und sehr große Harken', async () => {
    expect((await pdfErzeugen(arbeitsstand(neu({ einsatz: '', stellen: [] })))).blaetter).toBe(1);
    const tief = ordnen(Array.from({ length: 30 }, (_, i) => stelle(`t${i}`, i ? `t${i - 1}` : '', { zusatz: ['THW_Einheiten/Zugtrupp', 'THW_Einheiten/Zugtrupp', 'THW_Einheiten/Zugtrupp'] })));
    expect((await pdfErzeugen(arbeitsstand(neu({ stellen: tief })))).blaetter).toBeGreaterThan(1);
    const viele = neu({ stellen: ordnen(Array.from({ length: 40 }, (_, i) => stelle(`n${i}`, i ? 'n0' : '', { name: 'Sehr lange Bezeichnung '.repeat(3), bemerkung: '🚒 '.repeat(20) }))) });
    const r = await pdfErzeugen(arbeitsstand(viele), T('09:00'));
    expect(r.blaetter).toBeGreaterThan(1);
    expect(dateiLesen((await datenAuslesen(r.bytes, PDF_DATEN)) ?? '')[0]?.stellen).toEqual(viele.stellen);
  });
  it('trennt lange Wörter möglichst am Bindestrich', () => {
    expect(umbrechen('FGr Wasserschaden-Pumpen', 18, (x) => x.length, 1)).toEqual(['FGr', 'Wasserschaden-', 'Pumpen']);
  });
  it('Dateiname', async () => {
    const s = await fertigstellen(neu({ einsatz: 'Hochwasser / Süd' }), T('09:00'));
    expect(dateiName(s, '.pdf')).toMatch(/^Fuehrungsharke_Hochwasser-Süd_Stand1_16\d{4}DEZ26\.pdf$/);
  });
});

describe('Taktische Zeichen', () => {
  it('jedes Zeichen ist vollständig und eindeutig', () => {
    expect(new Set(ZEICHEN.map((z) => z.id)).size).toBe(ZEICHEN.length);
    for (const z of ZEICHEN) {
      expect(z.f.length, z.id).toBeGreaterThan(0);
      for (const [d, f, l, , a] of z.f) {
        for (const p of a ? [d, a] : [d]) expect(p, z.id).toMatch(/^M[-\d. MLCZ]+$/);
        for (const c of [f, l]) expect(c, z.id).toMatch(/^(#[0-9A-F]{6})?$/);
      }
      expect(z.b[2] > z.b[0] && z.b[3] > z.b[1], z.id).toBe(true);
      expect(halbeHoehe([z])).toBeLessThanOrEqual(128);
    }
  });
  it('Stellen, Einheiten und Personen, keine Betroffenen', () => {
    expect(KATEGORIEN.every((k) => /(Führungsstellen|Einrichtungen|Einheiten|Personen)$/.test(k))).toBe(true);
    expect(zeichen('Personen/Verletzte_Person')).toBeNull();
    for (const id of vorlage().flatMap((s) => [s.z, ...s.zusatz])) expect(zeichen(id), id).not.toBeNull();
  });
  it('keine 1. und 2. Bergungsgruppe, keine FGr Beleuchtung und keine Führungskräfte davon', () => {
    expect(ZEICHEN.filter((z) => /\/[12]\._Bergungsgruppe|_B_[12]$|Beleuchtung|_Bel$/.test(z.id))).toEqual([]);
    expect(suchen('bergungsgruppe', 'THW_Einheiten').map((z) => z.n)).toEqual(['Bergungsgruppe', 'Bergungsgruppe ASH', 'Bergungsgruppe EGS']);
  });
  it('Träger nur in Führungsstellen', () => {
    const el = zeichen('Führungsstellen/EL');
    const tz = zeichen('THW_Einheiten/Technischer_Zug');
    expect([mitTraeger(el), mitTraeger(tz), mitTraeger(null)]).toEqual([true, false, false]);
    expect(zeichenSvg(el as NonNullable<typeof el>, 0, '<FW>')).toContain('>&lt;FW><');
    expect(zeichenSvg(tz as NonNullable<typeof tz>, 0, 'THW')).not.toContain('<text');
  });
  it('jedes Zeichen lässt sich in die PDF zeichnen', async () => {
    const stellen = ZEICHEN.map((z, i) => stelle(`z${i}`, '', { z: z.id, name: z.n }));
    expect((await pdfErzeugen(arbeitsstand(neu({ stellen })))).blaetter).toBeGreaterThan(5);
  });
  it('Suche findet Abkürzung und ausgeschriebenen Namen', () => {
    expect(suchen('ueal', 'THW_Einheiten')[0]?.id).toBe('Führungsstellen/UEAL');
    expect(suchen('el', 'Führungsstellen')[0]?.id).toBe('Führungsstellen/EL');
    expect(suchen('einsatzleitung', '')[0]?.id).toBe('Führungsstellen/EL');
    expect(suchen('zugtrupp', 'THW_Einheiten')[0]?.id).toBe('THW_Einheiten/Zugtrupp');
  });
});

describe('Fremde Daten', () => {
  it('werden in Form gebracht', () => {
    expect(normalisieren({})).toBeNull();
    const u = normalisieren({ id: 'x', stellen: [{ id: 'a', funk: 'q', st: ['<b>', '12345', 4], zusatz: ['1', '', '2', '3', '4'] }, null, 'x', { name: 'ohne Kennung' }], staende: [{ harke: 'andere', h: 'a' }, { harke: 'x' }] });
    expect(u?.stellen).toHaveLength(1);
    expect(u?.stellen[0]).toMatchObject({ funk: 'k', st: ['', '123', '4'], zusatz: ['1', '2', '3'] });
    expect(u?.staende).toEqual([]);
  });
});
