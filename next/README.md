# Webeditor mit zwei Web Workern

Der Prototyp öffnet PDFs lokal, zeigt die Seiten fortlaufend an und speichert Textnotizen als echte PDF-Annotationen. Das bestehende Projekt im Elternverzeichnis bleibt der vollständige Editor. Die Vercel-Konfiguration veröffentlicht weiterhin den bisherigen Build.

## Lokal starten

Unter Linux x86_64 mit Node.js 24, npm, rustup, einem C-Compiler und Python 3 im Stammverzeichnis beginnen. Die Datei rust-toolchain.toml wählt Rust und das WASM-Ziel aus. Der Build benötigt Zugriff auf das im Cargo-Manifest gepinnte GitHub-Repository PDF-Tool.

```sh
bash scripts/install-build-tools.sh
cd next
npm ci
npm run release
npm run preview
```

Der statische Build liegt in next/dist. Für UI-Änderungen genügt danach npm run dev. Nach Änderungen am Rust-Adapter npm run engine ausführen. Auf anderen Plattformen wasm-bindgen-cli 0.2.129 und optional wasm-opt separat installieren.

## Ausprobieren

1. PDF ins Fenster ziehen. Im Seitenfeld eine Nummer eingeben und mit Enter bestätigen.
2. Zoomen, „Notiz“ wählen und auf die Seite klicken. Mit der Tastatur setzt ein zweites Enter die Notiz in die Seitenmitte.
3. Text eingeben und hinzufügen. Die Markierung öffnet den Text. Strg+Z und Strg+Umschalt+Z ändern den Verlauf.
4. Über „Herunterladen“ oder Strg+S speichern. Die heruntergeladene PDF öffnen und die Notiz kontrollieren. Auf macOS funktioniert auch die Befehlstaste.

## Automatische Prüfung

Im Verzeichnis next mit Chromium und Python in einer virtuellen Umgebung ausführen. Falls Chromium woanders installiert ist, CHROMIUM auf den Pfad zur ausführbaren Datei setzen. Port 4173 muss frei sein.

```sh
python3 -m pip install 'pypdf>=6,<7'
npm run check
```

Der Test baut die Anwendung, prüft das Startbudget von 250 kB gzip und startet vorübergehend einen lokalen Server. Er erzeugt eine PDF mit 500 Seiten. pypdf prüft unabhängig vom Editor den Erhalt der bisherigen Bytes, die Seitengeometrie und die Position und den Inhalt der Notizen nach zwei Downloads. Der Test für das Laden misst lokal in frischen Chromium-Kontexten. Die Werte hängen von CPU und Netzwerk ab. RUNS steuert die Anzahl der Durchläufe.

## Aufbau und Grenzen

- Auf der Startseite lädt der Browser HTML, CSS und JavaScript. Erst die Dateiauswahl startet render.worker.ts mit dem lokal gebündelten PDFium aus @embedpdf/pdfium. Diese Distribution liefert eine typisierte JavaScript-Schnittstelle für den direkten Betrieb im Worker. Die vorhandene Desktop-Oberfläche und ihre Bindings entfallen.
- Der Worker liest zunächst alle Seitenmaße. Die Oberfläche hält Platzhalter für alle Seiten und rendert nur den sichtbaren Bereich mit 250 Pixeln Vorlauf. Pro Seite gelten maximal vier Millionen Rasterpixel und 4096 Pixel Kantenlänge. Bei sehr hoher Vergrößerung sinkt die Schärfe. Kachelrendering und ein Vergleich mit dem bisherigen Editor stehen noch aus.
- Die erste neue Notiz startet edit.worker.ts mit dem gepinnten pdftool-core über wasm-bindgen. Der zweite Worker hält eine eigene Dokumentkopie. Neue Notizen liegen als DOM-Elemente über dem Original. PDFium rechnet Klicks in PDF-Koordinaten um. Rust verwaltet den Verlauf und schreibt inkrementelle Revisionen.
- Nur eine Datei ist gleichzeitig aktiv. Bestehende Textnotizen lassen sich lesen. Verschieben, Löschen, andere Annotationsarten, Formulare, OCR, Schwärzen, Signaturen und weitere Werkzeuge bleiben im bisherigen Editor. Geschützte Dokumente sind für die Bearbeitung ausgeschlossen. Ein Download signalisiert nur den Start des Vorgangs. Vor dem Schließen prüfen, ob die Datei gespeichert wurde.
- Vor der Umstellung fehlen unter anderem Tests für komplexe und große gescannte Dokumente, Speicherverbrauch, Firefox und Safari sowie der vollständige Funktionsvergleich.
