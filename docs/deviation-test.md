# Abweichungskarte auf dem MacBook prüfen

Nach unabhängiger Freigabe des Commits im Plugin-Arbeitsbaum starten. Der Lauf verwendet den vorhandenen Playwright-Chromium headless und erzeugt alle Modelle in einem temporären Verzeichnis. Der Harness und Chromium beenden sich am Ende.

```sh
python3 -I ~/orca/tools/testplatz.py --art mittel --zweck "Model Viewer Geometrietests" -- node --test test/deviation.test.mjs test/ply-faces.test.mjs test/compare.test.mjs test/compare-stage2.test.mjs test/threemf.test.mjs test/formats.test.mjs
python3 -I ~/orca/tools/testplatz.py --art mittel --zweck "Model Viewer UI-Prüfung" -- node dev/e2e-compare2.mjs --deviation
```

Der UI-Lauf prüft in DE und EN die Einheitenzuweisung per Tab, der nativen Buchstabenauswahl und Enter. Er prüft den geänderten Auswahlwert und das native Änderungsereignis. Er prüft außerdem Fehler beim Laden von A und B, die Farben der lokal geänderten Fläche und die 3MF-Maße. Die Modelle enthalten ausschließlich synthetische Geometrie.

## Lokalen Harness für weitere UI-Schritte starten

```sh
viewer_samples=$(mktemp -d)
python3 -B dev/make_deviation_samples.py --out "$viewer_samples"
python3 dev/harness_server.py 8765 --sample-dir "$viewer_samples"
```

Playwright Chromium headless mit `http://127.0.0.1:8765/h/index.html?file=plate-points.ply&lang=de` verbinden. Die URL akzeptiert auch `plate-mesh.ply` und `plate-mm.3mf`. Dateien für B über den Dateieingang `#file-input-b` aus dem erzeugten Verzeichnis setzen. Nach dem Prüfen den Harness beenden und sein temporäres Modellverzeichnis löschen.

| Fall | Erwartung |
| --- | --- |
| `plate-points.ply` | Info zeigt Rohmaße 120 × 50 × 0. Millimeter wählen und festlegen. X zeigt 120 mm. Dateien kennzeichnet die Einheit als selbst festgelegt, und die Zuweisungsmeldung zeigt keine Dreiecke. Den Punktgrößenregler mit Tab und Pfeiltasten bedienen. Netzprüfung meldet, dass kein Netz vorhanden ist. |
| A und B mit `plate-points.ply` | A und B in Millimetern bestätigen, für beide +Y und „Gleicher Ursprung“ verwenden. RMS und Maximum in beiden Richtungen sind 0 mm. |
| B durch `plate-points-plus-5.ply` ersetzen | B wieder in Millimetern bestätigen. Gleicher Ursprung bei gleicher Aufwärtsachse ergibt in beiden Richtungen 5 mm. |
| B durch `plate-mesh.ply` ersetzen | Die Abweichungskarte erklärt, dass gemischte Punkt- und Netzdaten nicht vergleichbar sind. |
| A und B durch `invalid.ply`, `invalid-face.ply`, `invalid-duplicate-face.ply` und `invalid-conflicting-face.ply` zu ersetzen versuchen | Jede Datei erzeugt eine sichtbare Fehlermeldung. Beide bisherigen Modelle und die zugewiesene Einheit von A bleiben erhalten. Esc blendet die Meldung von A aus. |
| Danach `valid-colored-face.ply` in B und `plate-mesh.ply` in A öffnen | B zeigt ein farbiges Dreieck mit der alternativen PLY-Feldbezeichnung `vertex_index`. A zeigt das indizierte Netz mit 12 Dreiecken. |
| `local-flat.ply` und `local-plus-2.ply` vergleichen | A per Tab und Enter prüfen. Das Netz hat vier Dreiecke, und im A/B-Zahlenvergleich steht 4 zu 4 mit Differenz 0. B zeigt zuerst Rohmaße und eine unbestätigte Einheit. Beide Einheiten als mm bestätigen, Ursprung und +Y beibehalten. Die Kopfzeile und die Messung zeigen die bestätigte Einheit. Eine Fläche bleibt blau bei 0 mm, die andere erscheint orange bei 2 mm. Bei 1360 × 890 ist die Legende von 0 bis 2 mm ohne Scrollen neben der Karte sichtbar. RMS ist in beiden Richtungen rund 1,4142 mm. |
| `local-flat.ply` in mm und `local-plus-2.ply` in cm | Die Zahlenansicht zeigt die Dreieckszeile und erklärt, dass Größen und Volumen dieselbe bestätigte Einheit voraussetzen. |
| `plate-mesh.ply` als A | Die Netzprüfung findet 12 Dreiecke. |
| `plate-mm.3mf` als A | Info zeigt 120 × 50 × 6 mm. |

Die Karte zeigt Messpunkte mit gemeinsamer Millimeterskala. Netzstichproben bestehen aus Ecken und Dreiecksmitten. Abstände bis einschließlich 0,001 mm werden als null dargestellt. Punktwolken verwenden den nächsten Punkt. Die Option „Boden und Mitte“ verschiebt B für die Messung. Damit kann ein reiner Lageversatz verschwinden.
