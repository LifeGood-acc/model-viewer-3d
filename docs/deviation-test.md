# Abweichungskarte auf dem MacBook prüfen

Nach unabhängiger Freigabe des Commits im Plugin-Arbeitsbaum starten. Der Lauf verwendet den vorhandenen Playwright-Chromium headless und erzeugt alle Modelle in einem temporären Verzeichnis. Der Harness und Chromium beenden sich am Ende.

```sh
python3 -I ~/orca/tools/testplatz.py --art mittel --zweck "Model Viewer Geometrietests" -- node --test test/deviation.test.mjs test/compare.test.mjs test/compare-stage2.test.mjs test/threemf.test.mjs test/formats.test.mjs
python3 -I ~/orca/tools/testplatz.py --art mittel --zweck "Model Viewer UI-Prüfung" -- node dev/e2e-compare2.mjs --deviation
```

Der UI-Lauf prüft die deutsche Einheitenzuweisung und Fehlerzustände sowie das englische Netz und die 3MF-Maße. Die Modelle enthalten ausschließlich synthetische Geometrie.

## Lokalen Harness für weitere UI-Schritte starten

```sh
viewer_samples=$(mktemp -d)
python3 -B dev/make_deviation_samples.py --out "$viewer_samples"
python3 dev/harness_server.py 8765 --sample-dir "$viewer_samples"
```

Playwright Chromium headless mit `http://127.0.0.1:8765/h/index.html?file=plate-points.ply&lang=de` verbinden. Die URL akzeptiert auch `plate-mesh.ply` und `plate-mm.3mf`. Dateien für B über den Dateieingang `#file-input-b` aus dem erzeugten Verzeichnis setzen. Nach dem Prüfen den Harness beenden und sein temporäres Modellverzeichnis löschen.

| Fall | Erwartung |
| --- | --- |
| `plate-points.ply` | Info zeigt Rohmaße 120 × 50 × 0. Millimeter wählen und festlegen. X zeigt 120 mm. Den Punktgrößenregler mit Tab und Pfeiltasten bedienen. Netzprüfung meldet, dass kein Netz vorhanden ist. |
| A und B mit `plate-points.ply` | A und B in Millimetern bestätigen, für beide +Y und „Gleicher Ursprung“ verwenden. RMS und Maximum in beiden Richtungen sind 0 mm. |
| B durch `plate-points-plus-5.ply` ersetzen | B wieder in Millimetern bestätigen. Gleicher Ursprung bei gleicher Aufwärtsachse ergibt in beiden Richtungen 5 mm. |
| B durch `plate-mesh.ply` ersetzen | Die Abweichungskarte erklärt, dass gemischte Punkt- und Netzdaten nicht vergleichbar sind. |
| B durch `invalid.ply` ersetzen | B bleibt sichtbar und die Fehlermeldung erscheint. Dasselbe für A ausprobieren. Abbrechen und Esc prüfen. |
| `plate-mesh.ply` als A | Die Netzprüfung findet 12 Dreiecke. |
| `plate-mm.3mf` als A | Info zeigt 120 × 50 × 6 mm. |

Die Karte zeigt Messpunkte mit gemeinsamer Millimeterskala. Netzstichproben bestehen aus Ecken und Dreiecksmitten. Abstände bis einschließlich 0,001 mm werden als null dargestellt. Punktwolken verwenden den nächsten Punkt. Die Option „Boden und Mitte“ verschiebt B für die Messung. Damit kann ein reiner Lageversatz verschwinden.
