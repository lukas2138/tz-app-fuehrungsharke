# TZ-App Führungsharke

Web-App zum Erstellen einer **Führungsharke** nach der Vorlage: Führungsstellen, Einheiten und Personen mit taktischen Zeichen, einander unterstellt –
Weitergabe als PDF (DIN A4 hoch), Link oder QR-Code. Alles läuft im Browser, kein Login, kein Server, keine Cloud.

**Aufruf:** https://fuehrungsharke.tz-lehrte.de/ (GitHub Pages)

## Funktionen

Die ausführliche Bedienungsanleitung steht in der App unter **„Anleitung“** (auf dem Handy „?“) (`anleitung.html`).
**Sie wird bei jeder Änderung der App mit angepasst** (siehe `CLAUDE.md`).

- **Harke wie Vorlage**: beliebig viele Ebenen, Verbindungslinien, Reihenfolge und Unterstellung jederzeit änderbar.
- **Je Stelle oder Einheit**: taktisches Zeichen (Führungsstellen mit Träger, z. B. FW oder THW), bis zu drei Zeichen daneben, Bezeichnung, Funkrufname,
  Kanal (mit Sprechart G/W und Band O/U) oder Rufgruppe (mit TMO/DMO), jeweils auch ↑ und ↓, Mobilnummer, Stärke (`F/UF/H=Gesamt`), Herkunft, Bemerkung. Summe der Stärken.
- **430 taktische Zeichen** für Stellen, Einheiten und Personen mit Suche und Kategorien.
- **Übernahme aus der Kräfteübersicht** (`tz-app-kraefteuebersicht`): per Knopf auf demselben Gerät, per PDF, Datei, Link oder QR-Code.
- **Arbeitsstand und Stände**: laufend änderbar; „Fertigstellen“ schreibt den jetzigen Stand mit Datum/Uhrzeit und Prüfsumme (SHA-256) fest.
- **PDF** (DIN A4 hoch, Vektoren) nach Vorlage, bei Bedarf verkleinert oder auf mehreren Blättern. Sie enthält die Daten als eingebettete Datei
  `tz-fuehrungsharke.json` und lässt sich wieder einlesen.
- **Weitergabe**: PDF teilen (Teilen-Menü), Link, QR-Code (mehrteilig bei großen Harken), QR-Codes als PDF, Handy als QR-Scanner für den PC.
- **Übergabe an die Lagekarte** (`tz-app-lagekarte`): vorbereitet, aber **noch nicht verfügbar**, weil es die App noch nicht gibt (Issue #2).
- Helles/dunkles Layout, offline-fähig (PWA), Sicherung aller Harken als Datei.

## Aufbau

TypeScript (strict) mit [Vite](https://vite.dev/), Tests mit Vitest. GitHub Actions baut bei jedem Push auf `main`
und veröffentlicht `dist/` auf GitHub Pages (`.github/workflows/pages.yml`).
In den Repository-Einstellungen muss unter *Settings → Pages → Source* „GitHub Actions“ gewählt und als
*Custom domain* `fuehrungsharke.tz-lehrte.de` eingetragen sein (DNS: CNAME `fuehrungsharke` → `lukas2138.github.io`).

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/style.css` | Oberfläche (Design wie TZ-App Meldung) |
| `anleitung.html` | Anleitung – bei jeder Änderung mitpflegen |
| `src/main.ts` | Bedienung |
| `src/harke.ts`, `src/typen.ts` | Fachlogik: Unterstellung, Reihenfolge, Stärke, Stände, Prüfsumme, Zusammenführen |
| `src/kraefte.ts` | Daten der Kräfteübersicht lesen und übernehmen |
| `bruecke.html`, `src/bruecke.ts`, `src/kanal.ts` | Übergabe aus der Kräfteübersicht an einen bereits geöffneten Tab |
| `src/zeichen.ts`, `src/zeichen.json` | taktische Zeichen als Pfade, Suche |
| `werkzeug/zeichen.py` | erzeugt `src/zeichen.json` aus dem Repository der Zeichen |
| `src/pdf.ts` | PDF nach Vorlage (A4 hoch) mit pdf-lib |
| `src/pdfdaten.ts` | Daten in der PDF einbetten/auslesen (gleichlautend mit tz-app-meldung) |
| `src/codec.ts` | Link/QR-Kodierung, Datei |
| `src/lagekarte.ts` | Übergabe an die Lagekarte (postMessage), Schalter `LAGEKARTE_VORHANDEN` |
| `src/kopplung.ts`, `src/geraete.ts` | Verbindung zur Lagekarte auf einem anderen Gerät (PeerJS/WebRTC) |
| `src/offline.ts`, `src/codeaustausch.ts` | Kopplung ohne Internet |
| `src/fernscanner.ts`, `src/qr.ts`, `src/qrleser.ts` | Handy als Scanner, QR-Codes erzeugen und lesen |
| `src/thema.ts`, `src/zeit.ts`, `src/speicher.ts` | hell/dunkel, Zeitformate, localStorage |
| `test/` | Tests |

```bash
npm ci
npm run dev        # Entwicklungsserver
npm test           # Tests
npm run build      # Typprüfung + Tests + Build nach dist/
```

Für einen lokalen Test der Übergabe an die Lagekarte: `VITE_LAGEKARTE_ADRESSE=http://localhost:5174/ npm run dev` (gibt die Übergabe frei).

Taktische Zeichen aktualisieren: `python3 werkzeug/zeichen.py <Klon von jonas-koeritz/Taktische-Zeichen>` (braucht `fonttools` und `brotli`).

## Lizenzen

- Taktische Zeichen: [Jonas Köritz](https://github.com/jonas-koeritz/Taktische-Zeichen), CC BY 4.0 (`public/LICENSE-Taktische-Zeichen.txt`);
  geändert: in Pfade umgewandelt, Beschriftungen aus Roboto Slab (Apache 2.0), bei Führungsstellen um den Träger ergänzt
- pdf-lib: MIT · PeerJS: MIT · fflate: MIT · qrcode-generator (Kazuhiko Arase): MIT · jsQR (Cosmo Wolfe): Apache 2.0
- Layout nach der Vorlage „Führungsharke“
