# PDF Webeditor

Die Oberfläche in diesem Verzeichnis verarbeitet Dateien lokal. Sie lädt PDFium beim Öffnen, den Rust-Editor beim Bearbeiten und die Konvertierungsfunktionen beim Export. Ein separates Fenster bietet die übrigen Funktionen des klassischen Editors.

## Bedienung

| Werkzeug | Funktion |
|---|---|
| Suche | Strg+F, Enter und Umschalt+Enter. Text auf der Seite markieren und kopieren. Die Positionen basieren auf Wortgrenzen. |
| Notiz, Stift und Markierung | Auf die Seite klicken bzw. ziehen. Strg+Z und Strg+Umschalt+Z ändern den Verlauf der neuen Anmerkungen. Strg+S startet den Download. |
| Seiten | Drehen, verschieben, löschen, extrahieren und eine weitere PDF einfügen. Seitenbereiche wie 1–3, 5 sind möglich. |
| Formular | Ausfüllbare Textfelder, Kontrollkästchen, Optionsfelder und einfache Auswahllisten über einen Dialog bearbeiten. |
| OCR | Durchsuchbare Textebene auf der aktuellen gescannten Seite anlegen. Deutsch, Englisch oder beide Sprachen. |
| Bilder & Druck | PNG und JPEG für ausgewählte Seiten oder Druckansicht der aktuellen PDF. Für mehrere Seiten ggf. mehrere Downloads im Browser erlauben. |
| Export | Komprimierte PDF, PDF/A-2b oder Word-Kopie. PDF/A-Konformität vor Archivierung unabhängig prüfen. Konvertierung kann Signaturen ungültig machen. |
| Alle Werkzeuge | Text- und Bildbearbeitung, Formularentwurf, Schwärzen, Bereinigung, Signaturen, Passwortschutz, Vergleich, Barrierefreiheit und weitere Funktionen des klassischen Editors. |

„Alle Werkzeuge“ öffnet einen weiteren Tab und überträgt den aktuellen Stand als lokale Kopie namens Dokument.pdf. **Änderungen in diesem Tab separat speichern.** Der erste Tab übernimmt sie nicht automatisch. Bei passwortgeschützten Dateien den klassischen Editor bereits vor der Dateiauswahl öffnen. Pop-ups für die eigene Seite zulassen.

Änderungen an der Seitenstruktur, das Übernehmen eines Formulars und die Texterkennung beginnen einen neuen Bearbeitungsverlauf. Beim Löschen können Inhalte in älteren Revisionen verbleiben. Zum Entfernen sensibler Informationen die Schwärzungsfunktion im klassischen Editor nutzen.

## Bauen und bereitstellen

Linux x86_64 mit Node.js 24, npm, rustup, einem C-Compiler und Zugriff auf den gepinnten Stand von PDF-Tool. Im Stammverzeichnis beginnen.

```sh
bash scripts/install-build-tools.sh
cd next
npm ci
npm run release
npm run preview
```

Das gesamte Verzeichnis next/dist einschließlich classic/ unter einer eigenen URL mit abschließendem Schrägstrich bereitstellen. Indexdateien aktivieren, .wasm mit application/wasm ausliefern und nur die gehashten Dateien unter assets/ langfristig cachen. Das bestehende Vercel-Projekt verwendet weiter den klassischen Einstiegspunkt. Den Produktionsserver erst nach eigener Prüfung umstellen.

Für den Build mit bereits erstelltem, vertrauenswürdigem klassischem Editor CLASSIC_DIST auf dessen entpacktes dist-Verzeichnis setzen. Beispiel für das CI-Artefakt desselben Repository-Stands:

```sh
CLASSIC_DIST=/pfad/zum/pdf-webeditor-dist npm run release
```

npm run build allein baut nur die Oberfläche mit vorhandenen WASM-Modulen. Für die vollständige Ausgabe anschließend node package-classic.mjs ausführen. Für lokale Änderungen an den Rust-Bindings npm run engine ausführen. Die optionale lopdf-Abhängigkeit normalisiert die Querverweistabelle vor dem Komprimieren.

## Prüfen

Chromium und eine Python-Umgebung mit pypdf und reportlab bereitstellen. CHROMIUM kann den Standardpfad /usr/bin/chromium überschreiben. Der Testserver belegt vorübergehend Port 4173.

```sh
python3 -m pip install 'pypdf>=6,<7' reportlab
npm run check
```

Nach einem vollständigen Build genügen npm run budget und node tests/check.mjs. Die Tests erzeugen lokale Prüfdokumente, verifizieren Downloads unabhängig mit pypdf und messen die erste Darstellung in frischen Chromium-Kontexten. Das Startbudget beträgt 250 kB gzip.

## Grenzen

Die Oberfläche hält Platzhalter für alle Seiten und rendert den sichtbaren Bereich mit 250 Pixeln Vorlauf. Die Auflösung ist pro Seite auf ungefähr vier Millionen Pixel und 4096 Pixel Kantenlänge begrenzt. Bei hohem Zoom sinkt die Schärfe. Worker halten eigene Dokumentkopien. Die Übertragung in den klassischen Editor kann den Speicherverbrauch weiter erhöhen. Die Spezialwerkzeuge dort verwenden weiterhin den bisherigen egui-Build. Firefox, Safari, sehr große Scans und die vollständige Funktionsgleichheit sind noch separat zu prüfen.
