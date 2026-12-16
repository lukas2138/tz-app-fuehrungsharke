# Regeln für Änderungen an tz-app-fuehrungsharke

## Anleitung immer mitpflegen (verbindlich)

`anleitung.html` beschreibt die Nutzung und alle Möglichkeiten der App. **Bei jeder Änderung** an Funktionen,
Bedienung, Knopf- oder Feldbeschriftungen, Formaten, PDF-Ausgabe, Weitergabe/Einlesen, Übernahme aus der Kräfteübersicht, Übergabe an die Lagekarte,
Grenzen oder Verhalten **wird `anleitung.html` im selben Commit angepasst**. Die Anleitung darf nie etwas beschreiben, das es
nicht (mehr) gibt, und muss jede neue Funktion enthalten. Danach `README.md` auf Stimmigkeit prüfen.
`test/anleitung.test.ts` prüft, dass jeder Knopf der App in der Anleitung vorkommt.

Ausnahme: rein interne Änderungen ohne sichtbare Auswirkung (Refactoring, Tests, Build).

## Weitere Arbeitsweise

- Vom Nutzer im Chat genannte Issues als GitHub-Issue im Repo anlegen und mit `Fixes #n` im Commit schließen.
- Sprache in Oberfläche, Anleitung, Commits und Issues: Deutsch.
- `npm run build` (Typprüfung + Tests + Build) muss vor dem Push durchlaufen.
- Link und QR-Code verwenden die feste Adresse `https://fuehrungsharke.tz-lehrte.de/` (`src/codec.ts`, `APP_ADRESSE`).
- Vom Nutzer entschieden: Layout nach der Vorlage „Führungsharke“, aber ohne die drei farbigen Kästen rechts (sie haben keine Bedeutung); Funk analog
  (Kanal, Sprechart G/W, Band O/U, geschrieben G/O, G/U, W/O, W/U) und digital (Rufgruppe, Betriebsmodus DMO/TMO); PDF in DIN A4 hoch; Einheiten aus der Kräfteübersicht auch per Knopf übernehmbar.
- Einheiten werden nur einmal erfasst: in der Kräfteübersicht. Übergeordnete Führungsstellen werden hier von Hand ergänzt.
- Ergänzt gegenüber der Vorlage: Rahmen und Titelzeile mit Einsatz und Stand wie in der Kräfteübersicht, Bezeichnung, Stärke, Herkunft, Bemerkung, Gesamtstärke.
- Schreibweise der Stärke (`F/UF/H=Gesamt`, Gesamt unterstrichen) und Kennungen der Zeichen sind wie in tz-app-schadenkonten und tz-app-kraefteuebersicht.
- `Harke.stellen` ist immer geordnet (`ordnen` in `src/typen.ts`): jede Stelle steht vor den ihr unterstellten. Jede Änderung läuft über `src/harke.ts`.
- `src/pdfdaten.ts` ist gleichlautend mit tz-app-meldung; der Name der eingebetteten Datei steht in `src/codec.ts`.
- Beim Einlesen werden nicht festgeschriebene Änderungen nie überschrieben (`zusammenfuehren` in `src/harke.ts`).

## Taktische Zeichen

`src/zeichen.json` wird mit `werkzeug/zeichen.py` aus einem Klon von
[jonas-koeritz/Taktische-Zeichen](https://github.com/jonas-koeritz/Taktische-Zeichen) erzeugt und nicht von Hand geändert. Die Kennungen stehen in
gespeicherten und weitergegebenen Daten: vorhandene nicht umbenennen. Nicht übernommene Zeichen stehen im Skript unter `BETROFFENE` und `ENTFALLEN`
(1. und 2. Bergungsgruppe, FGr Beleuchtung, jeweils samt Führungskräften). Fehlt ein Zeichen, wird die Stelle nur mit Text gezeigt.
Der Träger (FW, THW …) steht nicht im Zeichen, sondern wird von App und PDF in die Fahne geschrieben (`TRAEGER` in `src/zeichen.ts`).

## Schnittstelle zur App Kräfteübersicht (`tz-app-kraefteuebersicht`)

Hier empfangen, dort gesendet (`src/fuehrungsharke.ts`). Änderungen immer in beiden Repos.

- Daten: die PDF der Kräfteübersicht mit der eingebetteten Datei `tz-kraefteuebersicht.json`; außerdem deren Link/QR-Code (`#s=…`, Feld `k`).
- Neuer Tab: `https://fuehrungsharke.tz-lehrte.de/#kraefteuebersicht-empfang`. Diese App meldet `{ art: 'tz-fuehrungsharke-bereit' }` an `window.opener`,
  erhält `{ art: 'tz-kraefteuebersicht', name, pdf }` und antwortet `{ art: 'tz-fuehrungsharke-ergebnis', ok, text }`.
- Bereits geöffneter Tab: unsichtbares iframe `bruecke.html`. Nachrichten: `tz-fuehrungsharke-suchen`, `tz-kraefteuebersicht` →
  `tz-fuehrungsharke-bruecke-bereit`, `tz-fuehrungsharke-tabs`, `tz-fuehrungsharke-ergebnis`, `tz-fuehrungsharke-keiner`.
- `Stelle.id` einer übernommenen Einheit ist deren `Einheit.id`; daran wird sie beim nächsten Mal wiedererkannt.

## Schnittstelle zur App Lagekarte (`tz-app-lagekarte`, noch nicht vorhanden, Issue #2)

Nachgebildet nach tz-app-kraefteuebersicht. Bis die Lagekarte Führungsharken annimmt, steht `LAGEKARTE_VORHANDEN` in `src/lagekarte.ts` auf `false`;
beide Knöpfe zeigen dann nur einen Hinweis.

- Jede PDF enthält die eingebettete Datei `tz-fuehrungsharke.json`: `{ format: 'tz-fuehrungsharke', version: 1, exportiert, harken: [Harke] }`.
  In der PDF eines Standes steht genau eine Harke, deren `staende` nur diesen Stand enthält (`src/codec.ts`, Felder in `src/typen.ts`).
  `Harke.id` und `Stelle.id` bleiben über alle Stände gleich.
- Neuer Tab: `https://lagekarte.tz-lehrte.de/#fuehrungsharke-empfang`. Die Lagekarte meldet `{ art: 'tz-lagekarte-bereit' }` an
  `window.opener`, erhält `{ art: 'tz-fuehrungsharke', name, pdf }` und antwortet `{ art: 'tz-lagekarte-ergebnis', ok, text }`.
- Bereits geöffneter Tab: unsichtbares iframe `bruecke.html` der Lagekarte. Nachrichten: `tz-lagekarte-suchen`, `tz-fuehrungsharke` →
  `tz-lagekarte-bruecke-bereit`, `tz-lagekarte-tabs`, `tz-lagekarte-ergebnis`, `tz-lagekarte-keiner`.
- Anderes Gerät: `src/kopplung.ts` und `src/offline.ts` wie in tz-app-kraefteuebersicht, hier mit `fuehrungsharke` an dritter Stelle in `APP_NAME`.
  Die Lagekarte muss die Liste in dieser Reihenfolge übernehmen, weil `offline.ts` die Stelle überträgt. Weitere Quellen nur hinten anfügen.
