# 3D Model Viewer für Orca

[English](README.md) · Deutsch

<img src="assets/icon.png" width="96" height="96" alt="Logo des 3D Model Viewers: weißer Würfelumriss auf blauer Kachel">

Ein 3D-Modell im Editor-Tab von Orca öffnen und ansehen: drehen, zoomen, verschieben, Oberfläche oder Drahtgitter anzeigen, Texturen sowie Farben und Sichtbarkeit einzelner Teile ändern. Der Viewer läuft komplett in Orca, **offline und ohne Berechtigungen**.

![3D Model Viewer mit einer Rohrschelle, blauen Dreieckskanten und einem Häkchen bei „Watertight“](docs/images/cover.png)

## Schnellstart

1. In Orca **Einstellungen → Plugins** öffnen und **3D Model Viewer** installieren und aktivieren.
2. Ein vorhandenes Modell im Editor öffnen oder das Seitenleisten-Panel **3D Viewer** aufrufen und ein Modell hineinziehen.
3. Das Modell drehen, zoomen, Teile und Messwerte untersuchen oder eine Kopie exportieren. Die Eingabedatei wird nicht verändert.

**Dateien mit `.step` oder `.stp` öffnen?** Dafür gibt es den separaten [STEP Viewer 3D](https://github.com/LifeGood-acc/step-viewer-3d). Parametrische Bauteile lassen sich mit [3D Modeler](https://github.com/LifeGood-acc/3d-modeler) oder [3D Modeler Precise](https://github.com/LifeGood-acc/3d-modeler-precise) erstellen.

[Formate](#formate) · [Funktionen](#funktionen) · [Export](#export) · [Installation](#installation) · [Grenzen](#grenzen)

![Modell öffnen, Bauteile und Maße untersuchen, eine Kopie exportieren.](docs/images/workflow.svg)

## Formate

| Format | Dateiendungen | Hinweise |
| --- | --- | --- |
| glTF binär | `.glb` | Netze, Materialien, Texturen, Vertexfarben, Punkte und Linien. Meter, +Y nach oben (glTF-Spezifikation). **Draco**-Kompression (`KHR_draco_mesh_compression`) und meshopt werden dekodiert; KTX2/Basis-Texturen nicht (siehe *glTF in weiteren Formen*). |
| glTF Text | `.gltf` | Wie GLB. Puffer und Bilder als `data:`-URIs öffnen direkt aus Orca; **separate Dateien** (`.bin`, Bilder) werden gelesen, wenn die `.gltf` gemeinsam mit ihnen oder ein **Ordner** ausgewählt oder abgelegt wird (*Ordner wählen …*). |
| PLY | `.ply` | Binär und ASCII. Dreiecksnetze und **Punktwolken** (Regler für Punktgröße). Vertexfarben. 3D-Gaussian-Splat-Dateien im Format der Trainingswerkzeuge werden als **Splats**, auf Wunsch auch als farbige Punkte angezeigt. |
| Gaussian Splats | `.splat`, `.spz` | Splat-Szenen, als Splats angezeigt (siehe *Gaussian Splats*). `.ksplat` wird nicht unterstützt (keine Testdatei verfügbar). |
| OBJ | `.obj` | Geometrie und Vertexfarben. `.mtl`-Materialdateien und Texturbilder werden nicht gelesen (ein Plugin sieht nur die Datei, die es öffnet). |
| STL | `.stl` | Binär und ASCII. STL speichert keine Einheit; Maße werden als Einheiten (meist mm) angegeben. Z nach oben. |
| 3MF | `.3mf` | Mehrere Objekte, jeweils als Teil aufgeführt. Slicer-Projekte (Bambu Studio, Orca Slicer, PrusaSlicer) mit unterstützten Netzen in separaten `3D/Objects/*.model`-Dateien werden gelesen: Komponenten werden je Datei aufgelöst, Transformationen angewandt, Objekt- und Teilenamen sowie Filamentfarben aus der Slicer-Konfiguration gelesen; entpackte Größe auf 0,9 GB begrenzt. Die Einheit stammt aus der Datei. Nicht darstellbare Erweiterungen (z. B. Stabgitter und Schnitte oder nicht unterstützte Slicer-Metadaten) werden in den Details genannt, damit die Anzeige nicht fälschlich als vollständig erscheint. Z nach oben. |
| Blender | `.blend` | Netze als Teile mit der Eltern-Kind-Hierarchie und Transformationen der Datei, glatte oder flache Schattierung und pro Material Basisfarbe, Metallanteil und Rauheit des Principled BSDF (ein Teil je Materialslot). Unkomprimierte, gzip- und zstd-Dateien ab Blender 2.80; entpackte Größe etwa 600 MB begrenzt. **Nur lesend: Speichern in einer `.blend` ist nicht möglich**; Änderungen gehen in eine exportierte Kopie (GLB, OBJ, STL, PLY, 3MF). Objekte, deren Elternobjekt eine nicht angezeigte Kamera, Leuchte oder ein anderes Objekt ist, werden ohne dessen Transformation zu Wurzelobjekten. Sehr große Hilfsflächen (mehr als das Zwanzigfache der mittleren Objektgröße, z. B. eine 200-m-Hintergrundebene) sind anfangs ausgeblendet und werden nicht beim Einpassen berücksichtigt; ein Hinweis erscheint und sie können im Teilebaum eingeblendet werden. Nicht dargestellt, aber in Details genannt: Modifikatoren (nicht angewandt), Texturen und knotengesteuerte Farben, Kameras, Leuchten, Kurven, Text, Skelette, Animationen, Sammlungsinstanzen. Blender-5.0-Dateien werden noch nicht unterstützt. Z nach oben (nach Y oben gedreht). Die Einheit wird nicht gespeichert (Meter angenommen). |
| FBX, PCD, XYZ, G-Code | `.fbx`, `.pcd`, `.xyz`, `.gcode` | Siehe *Weitere Formate (0.10.0)*. |
| USDZ | `.usdz` | Zeigt nur einen Hinweis. USDZ ist für Apple AR Quick Look gedacht (im Finder auswählen und Leertaste drücken). |

## Funktionen

![Teile einer Szene in einer Liste; jedes lässt sich einzeln einfärben sowie ein- und ausblenden](docs/images/parts-light.png)

- **Navigation**: Ziehen zum Drehen, mit rechter Maustaste oder Umschalttaste ziehen zum Verschieben, scrollen zum Zoomen (in Richtung Mauszeiger). *Blick → Alles zeigen* (oder `R`) setzt die Kamera zurück.
- **Darstellung**: Fläche | Mesh (`W`: ein Schalter mit beiden Wörtern, aktives Wort blau), Texturen ein/aus (`T`; nur für Modelle mit Texturen und nur in den Darstellungen Original und Flach), Bodengitter (`G`), Achsen am Ursprung, Begrenzungsrahmen, *Mesh über der Fläche* (Darstellung > Erweitert), Rückseiten ein/aus.
- **Teile**: In Dateien mit mehreren Netzen, Materialien oder Objekten wird jedes einzeln mit einem Kontrollkästchen aufgeführt. *Farbe je Teil* gibt jedem Teil eine eigene Farbe. Ein Teil in Ansicht oder Liste anklicken (blau gestrichelter Rahmen); **Strg- oder Cmd-Klick** fügt hinzu oder entfernt, **Umschalt-Klick** in der Liste wählt einen Bereich, **Esc** hebt die Auswahl auf; ohne Taste (Trackpad, Touch) fügt die Schaltfläche *Mehrere wählen* neben der Liste bei jedem Klick ein Teil hinzu. Der Hinweis hinter dem „?“ der Karte *Bauteilbaum* erklärt dies in einer Zeile. Doppelklick auf eine Zeile blendet alle anderen Teile aus; *Alle Teile zeigen* / *Alle Teile ausblenden* / *Sichtbarkeit umkehren* ändern alle auf einmal. Teilekarte und Anzeige in der Ansicht zeigen Größe, Dreiecke und Modellanteil; weitere Teileinformationen ergänzen Oberfläche, Volumen, Netzprüfung, Material, Position und Instanz; bei zwei Teilen auch ihren Abstand.
- Menü *Blick*: Diagonal (3/4), vorne, hinten, links, rechts, oben, unten, von schräg unten (Auswahl oder Tasten `1`–`8`) und alles anzeigen (`R`). Jede Ansicht passt das gesamte Modell ein, unabhängig von der vorherigen Kameraposition; kein separater Ansicht-Knopf.
- **Schnitt** (Symbolleiste; die Karte öffnet sich bei aktiver Ebene, unter 1200 px als Tab): Modell entlang seiner eigenen X-, Y- oder Z-Achse schneiden, Ebene per Regler verschieben, Seite umkehren. Bei G-Code stattdessen **Schichten** verwenden: bis Schicht n / N verschiebt einen Höhenschnitt; die Anzeige der Leerfahrten lässt sich separat steuern.
- **Messen** (`M`): Abstand, Winkel, Kreisdurchmesser oder Kantenlänge (Leiste in der Ansicht mit Messarten und Teile-Abstand von zwei Teilen), siehe *Genauer hinsehen*. Kantenlänge misst eine gerade Modellkante von Ende zu Ende, an der die Oberfläche abknickt. Nur wenn keine passende Kante gefunden wird (Netz mit mehr als einer Million Dreiecken oder glattes Teil ohne 20-Grad-Kante in der Nähe des Klicks), wird ersatzweise eine Dreieckskante gemessen; ein Hinweis macht das deutlich.
- **Darstellung** (Menü): Schattierung und Deckkraft: *Original*, *Einfarbig grau*, *Normalen*, *Röntgen*, *Matcap*, *Facettiert* oder *Vertexfarben*; Regler für eine durchscheinende Ansicht.
- *Export…* öffnet einen Dialog für ein Bild, einen Film oder eine 3D-Datei (siehe unten). Bild speichern und Film im Studio-Menü öffnen denselben Dialog.
- **Animation**: glTF-Animationen abspielen, pausieren und Clip wählen.
- **Filter**: lange Teilelisten nach Namen durchsuchen.
- **Texturgröße**: große Texturen verkleinert anzeigen (maximal 4096, 2048 oder 1024 px), um GPU-Speicher zu sparen. Details zeigen den Texturspeicher.

![In einem schmalen Tab bleiben die Symbole der Werkzeugleiste erhalten, die Seitenleiste liegt unter der Ansicht](docs/images/narrow.png)

- [Darstellungseinstellungen für Farben, Bodengitter und Achsen](docs/images/look-menu.png).
- **Layout**: Symbolleiste oben mit einem Symbol vor jedem Wort (Blick, Fläche | Mesh mit Darstellung, Messen, Schnitt, Studio, Export und Mehr; ab 1300 px auch Öffnen, Diagonal, Vorne; bei schmalerem Fenster bleiben nur Symbole) und Statusleiste unten mit Seitenleistenknopf und Ansichtswerten (Dreiecke oder Punkte, Teile, Gitterschritt, Zoom), außerdem Orientierungswürfel und Maßstabsleiste in der Ansicht. Ab 1200 px zwei Kartenspalten um die Ansicht (*Dateien* und *Bauteilbaum* links; *Schnitt* bei aktiver Ebene, *Messungen*, *Bauteilinformationen*, *Maße*, *Volumen*, *Modell* und eingeklapptes *Bearbeiten* rechts); darunter eine Spalte mit Tabs Teile, Schnitt, Info, Bearbeiten (ab der ersten Messung auch Messungen n; eine Datei startet auf Teile oder Info, nie auf einem leeren Tab). Ziehen am Rand verändert die Panelgröße (auch Pfeiltasten; Doppelklick setzt zurück); Abschnitte einzeln einklappen, mit Schaltfläche oder `P` schließen; alle Einstellungen werden gespeichert. In schmalem Tab oder der Seitenleiste (unter 520 px) liegt das Panel unter der Ansicht, nicht mehr in die Werkzeugleiste passende Symbole (Studio, Export, Schnitt) wandern in **Mehr**, mit drei Gruppen: Dateien · Tastenkürzel · Zurücksetzen.
- **Info** (Modell-Karte, unter 1200 px Info-Tab): Dateigröße, Dreiecke, Vertices oder Punkte, Größe entlang der dateieigenen X-, Y- und Z-Achsen, Höhenbereich, Gitterschritt, Einheit, Texturgröße und -speicher (nur bei Modellen mit Texturen) sowie Ladezeit.
- **Orientierung**: Dateien geben nicht immer ihre Hochachse vor. +Y (glTF), −Y (OpenCV / COLMAP: y zeigt nach unten) oder +Z (CAD, 3D-Druck) wählen; Auswahl wird je Format gespeichert.
- **Große Dateien**: Die Ansicht wird nur bei Änderungen neu gezeichnet, somit beansprucht der inaktive Viewer keine GPU. Große Modelle werden während des Drehens mit geringerer Auflösung gezeichnet. Über etwa 1,5 Millionen Dreiecken oder 4 Millionen Punkten weisen die Details auf mögliches Ruckeln hin. Gemessen (Chrome auf Apple Silicon, 1280 × 800): ein Netz mit 1,85 Millionen Dreiecken benötigt 3,9 ms pro Bild, ein texturiertes Netz mit 2,17 Millionen Dreiecken 3,2 ms, 8,6 Millionen Punkte 10,8 ms.
- **Live**: Ändert sich die Datei auf der Festplatte (z. B. schreibt ein Programm eine neue Version), aktualisiert sich die Ansicht bei unveränderter Kamera.
- Die Oberfläche ist auf Englisch und Deutsch verfügbar (folgt der Sprache von Orca).

|  |  |
| --- | --- |
| ![Farbige Punktwolke eines Knotens vor dunklem Hintergrund](docs/images/cloud-dark.png) | ![Ein durch die Schnittebene geöffnetes 3MF-Modell](docs/images/section-3mf.png) |

## Ohne Datei öffnen: Startseite, Ziehen, Auswahl

Keine Datei im Arbeitsbereich nötig. Es gibt drei Wege zum leeren Viewer, in den sich ein Modell laden lässt:

- **Seitenleisten-Panel „3D Viewer“** (rechte Seitenleiste): immer verfügbar, zeigt die Startseite.
- **Neue Datei → „3D Viewer (Modell ablegen)“** (+-Menü der Tab-Leiste oder Befehlspalette): öffnet einen Tab mit Startseite.
- Jeder offene Viewer-Tab: Öffnen in der Symbolleiste (ab 1300 px) oder in der Karte Dateien; alternativ Datei direkt auf die Ansicht ziehen.

Auf der Startseite ein Modell aus Finder oder einem beliebigen Ordner hineinziehen oder **Datei wählen …** drücken. Nacheinander geladene Dateien ersetzen die Ansicht. Hineingezogene Dateien werden über die File API des Browsers gelesen; die Orca-Größengrenze für an Editoren übergebene Dateien (50 MiB, alle Formate) gilt hier **nicht**: gemessen in Chrome, ein hineingezogenes GLB mit 98 MB (2,2 Millionen Dreiecke) öffnete in 0,6 s, PLY mit 204 MB in 2,0 s, OBJ mit 79 MB in 1,2 s, mit etwa 200–300 MB JavaScript-Heap zusätzlich zur Datei. Über 150 MB wird nachgefragt, über 1,5 GB abgelehnt. Mehrere Dateien gleichzeitig: die erste unterstützte wird geöffnet, die übrigen werden als ignoriert gemeldet. Nicht unterstützte Formate erhalten eine klare Meldung (STEP verweist auf das Begleitplugin).

**Für Agenten:** bei jedem angezeigten Modell protokolliert der Viewer eine Zeile `model-viewer-3d-state {...json...}` (Dateiname beim Ziehen oder Auswählen, Format, Bytes, Dreiecke, Vertices, Punkte, Teile, Größe entlang der dateieigenen Achsen, Einheit, Ladezeit). Mit `orca plugin logs local.model-viewer-3d --json` lesen (Schlüssel installierter Plugins: `<publisher>.model-viewer-3d`). Ein Bild des Panels liefert `orca plugin shot <key> --panel viewer`. Begrenzung: das Plugin hat keine Berechtigungen und kann weder Dateien schreiben noch Pfade erfahren (Orca gibt Frames nur Dateinamen, niemals ihren Speicherort). `orca plugin logs` speichert nur Warnungen und Fehler; deshalb ist die Zustandszeile ein `console.warn`.

- **Die letzte Datei kommt zurück.** Orca erstellt den Frame eines Panels beim erneuten Anzeigen neu (rechte Seitenleiste geschlossen und geöffnet, anderes Panel im Vordergrund); ebenso einen erneut gezeigten Editor-Tab. Der zuvor gehaltene Seitenzustand geht damit verloren. Die zuletzt **abgelegte, ausgewählte oder eingefügte Datei** wird deshalb im eigenen Browserspeicher des Plugins (IndexedDB des Frames, nur auf diesem Computer, bis 200 MiB) aufbewahrt und beim Start des Panels bzw. der Startdatei ohne Dokument mitsamt Kameraposition und Anzeigeoptionen wieder geöffnet. Die nächste Datei ersetzt sie; Datei schließen (mit Rückfrage) löscht sie; über 200 MiB wird sie nicht gespeichert (Hinweis im Panel). Eine von Orca im Editor geöffnete Datei wird dadurch nie ersetzt. Frame-Starts sind für Agenten als `model-viewer-3d-boot`-Zeilen in `orca plugin logs` sichtbar.

## Zwei Dateien vergleichen (Stufen 1 und 2)

![Zwei Ansichten nebeneinander: eine 3MF-Baugruppe (A) und ein STL-Winkel (B) mit gekoppelten Kameras und Hinweis auf unterschiedliche Einheiten](docs/images/compare-light.png)

Der Vergleich stellt Modell **B** neben **A**. Die Datei für B wählen oder auf die rechte Hälfte ziehen. Links wird A ersetzt. Die Kopfzeilen nennen Datei, Typ und Maße in der verfügbaren Einheit. Standardmäßig steht B in seiner gespeicherten Größe auf As Boden und Mitte.

- **Maßstabsgetreu vergleichen** verwendet As Einheit für Kameras, Schnitt, Maßstabsleiste und Zahlenvergleich. Fehlende Einheiten lassen sich in der Vergleichsleiste bestätigen. 100 mm und 0,1 m erscheinen damit gleich groß. Die Einstellung gilt für die Vergleichsansicht.
- **Abweichungskarte** vergleicht Modelle mit bestätigten Einheiten und zeigt Abstände für A → B und B → A auf derselben Farbskala in Millimetern. Für jede Richtung zählt sie die Stichpunkte über der eingestellten Toleranz. Der [Leitfaden](docs/deviation-test.md) erklärt die Karte und die 3D-Druckprüfung.

- **Kameras** sind standardmäßig gekoppelt: Drehen, Verschieben oder Zoomen einer Ansicht bewegt die andere. Kopplung deaktivieren, um getrennt zu navigieren; beim erneuten Aktivieren übernimmt B A's Ansicht. Eine Ansichtsvorgabe oder alles anzeigen passt beide Modelle ein und wirkt auf beide.
- **Zahlen: A und B** zeigt Dreiecke und Teile sowie bei gemeinsamer bestätigter Einheit Maße und Volumen. Mit *Maßstabsgetreu vergleichen* rechnet die Tabelle Längen und Volumen in As Einheit um. Fehlende Werte fallen weg. Das Volumen setzt ein geschlossenes Netz voraus.
- **Speicher**: B bleibt für die Sitzung geladen. Der Viewer prüft Dateigrößen und schätzt vor dem Dekodieren den Aufwand für glTF-Texturen und Dreiecke. glTF-Begleitdateien zählen zur Dateigrenze. Bei Abbruch oder Ladefehler bleibt die aktuelle Ansicht sichtbar. Zum Wiederöffnen einer glTF mit Begleitdateien den Dateisatz erneut ablegen.
- **Freigabe**: B schließen, Vergleich erneut betätigen, Datei schließen und Seite schließen geben B's Geometrie, Texturen, Hilfsobjekte und Renderer frei. *B ersetzen …* behält das alte B, bis die neue Datei gelesen, dekodiert und auf darstellbare Geometrie mit gültigen Koordinaten geprüft ist, und gibt es erst dann frei; lässt sich die neue Datei nicht öffnen, bleibt das alte B und der Grund wird angezeigt.
- **Stufe 2 (Schnitt, B-Darstellung, Überlagerung)**:
  - Schnitt: die Schnittzeile schneidet **A und B** mit einer Ebene in Weltkoordinaten (A's Achsen nach seiner Hochachsen-Einstellung gedreht, B in derselben Welt; seine eigene Hochachse dreht nur B). Der Regler deckt mit B den Rahmen beider Modelle ab, damit auch ein größeres B geschnitten werden kann; ohne B bleibt er auf A beschränkt.
  - B-Schattierung und B-Deckkraft (Leiste unter den Ansichten): Original, einfarbig grau, Röntgen oder Normalen, 5–100 %. Ändert nur B; A behält seine eigenen Darstellungseinstellungen. Studio-Look bei B nicht aktiv (bräuchte zweite Schattenkarte).
  - Überlagerung: B wird in A's Szene (dieselben Objekte, keine Kopie) mit A's Kamera dargestellt: A einfarbig grau, B dunkelorange mit gewählter Deckkraft (Netze, Punkte und Linien). Orange unterscheidet sich nicht nur farblich, sondern auch in Helligkeit: 3,24:1 als Farben, mit Beleuchtung auf hellem und dunklem Orca-Hintergrund etwa 3,2:1 (`dev/e2e-compare2.mjs`); gegenüber dunklem Orca-Hintergrund erreicht gezeichnetes Orange etwa 2,9:1. Auf dem Studio-Drehteller dreht B zusammen mit A. Beim Beenden übernimmt B wieder A's Kamera, falls gekoppelt. Gleicher Ursprung bewegt nichts (für zwei Revisionen einer CAD-Datei); Boden und Mitte verschiebt wie in der Nebeneinanderansicht (für verschiedene Ursprünge, etwa Scans). Die Wahl, was B hinzufügt oder was A über B hinaus hat, entscheidet, welche Seite bei exakt übereinanderliegenden Flächen Vorrang hat: im ersten Fall ist Grau A (oder gleich), Orange B über A hinaus; im zweiten Orange B (oder gleich), Grau A über B hinaus. Legende erläutert dies. Visuelle Kennzeichnung, keine berechnete Differenz: in A liegende Teile von B bleiben verborgen, keine Abstands-Heatmap.
  - **Grenzen**: Ursprung, Orientierung und Einheit bestimmen, wie gut die Formen in der Überlagerung übereinanderliegen. *Maßstabsgetreu vergleichen* wirkt auch hier. A ist während der Überlagerung grau. Mit *B schließen*, *Vergleich* oder *Datei schließen* endet die Überlagerung.
- **Modell B**: Studio-Look, Explosionsdarstellung, Animation, Messen und Export gelten für A. Splat-Dateien erscheinen in B als farbige Punkte. Eine glTF mit Begleitdateien lässt sich als gemeinsamer Dateisatz auf B ablegen.

## Export

*Export…* in der Werkzeugleiste (oder `E`) öffnet den Dialog *Exportieren*: *Bild*, *Film* oder *3D-Datei* (und das Format) wählen, *Kopie erstellen* und anschließend *Speichern unter …* anklicken. Orcas Speicherdialog fragt nach dem Ziel. **Die Originaldatei wird nie verändert**, und ohne diesen Klick wird nichts geschrieben. (Zwei Schritte sind nötig, weil der Speicherdialog einen frischen Klick benötigt und eine große Datei länger zur Erstellung braucht, als der Klick gültig bleibt. So kann das Panel außerdem zuerst die Größe anzeigen.)

| Format | Was die Kopie enthält | Was nicht erhalten bleibt |
| --- | --- | --- |
| **GLB** | Netze, Materialien, Texturen, glTF-Animationen, Punktwolken; Y nach oben | Draco- und meshopt-Kompression (die Kopie wird ohne sie geschrieben), unbekannte glTF-Erweiterungen und Extras; KTX2-Texturen können hier nicht gelesen werden und fehlen, die Datei kann größer werden |
| **STL** | alle Dreiecke als ein binärer Körper; Z nach oben | Farben, Teilenamen, Texturen, Einheiten, Punktwolken |
| **OBJ** | ein Objekt pro Teil; Farben als Vertex-Farben (`v x y z r g b`) | Materialdatei, Texturen |
| **PLY** | Netze und Punktwolken mit Vertex-Farben (binär) | Teilenamen, Texturen, andere Eigenschaften wie Splat-Daten |
| **3MF** | Geometrie, Teilenamen, **eine Farbe pro Teil**, Einheit (Kernspezifikation) | Slicer-Daten (aufgemalte Farben, Profile, Platten, Höhenbereiche), Vertex-Farben, Texturen, Punktwolken |
| *GLB, komprimiert (unter einer Größe)* | wie GLB, verkleinert auf eine Zielgröße (siehe Werkzeuge) | exakte Genauigkeit (Positionen, Normalen und Farben behalten weniger Bits), ursprüngliche Texturkodierung |
| **PNG** | aktuelle Ansicht; längere Kante 1920 oder 3840 px; bei transparentem Hintergrund nur das Modell (ohne Raster, Achsen und Box) | |
| **WebM** | eine Umdrehung um das Modell (4, 8 oder 15 s), aufgenommen aus der aktuellen Ansicht | |

Optionen: *Nur sichtbare Teile* lässt in der Teileliste ausgeblendete Teile weg; *Oben in der Kopie* dreht das Modell so, dass +Y (glTF), +Z (CAD, Druck) oder die dateieigenen Achsen nach oben zeigen (Standard: Konvention des Formats, Y für GLB, Z für STL und 3MF, unverändert für OBJ und PLY). Das Panel nennt vor dem Speichern die Verluste pro Format und zeigt **die Größe der Kopie im Verhältnis zu Orcas Grenzen**: Bis 50 MiB kann Orca eine Kopie in einem Tab öffnen (GLB, STL, 3MF, PLY, OBJ); zwischen 50 und 64 MiB lässt sie sich speichern, aber nicht in einem Tab öffnen (stattdessen in den Viewer ziehen oder *Andere Datei öffnen …* wählen); über 64 MiB lehnt der Speicherdialog sie ab. Das Modell dann zunächst verkleinern (für glTF: `gltfpack -cc`). Eine 3MF aus einem Slicer wird nie zurückgeschrieben: Die Kopie ist eine einfache 3MF ohne Slicer-Daten.

## Werkzeuge: Arbeitskopie ändern

Die Karte **Bearbeiten** der Seitenleiste (unter 1200 px der Tab **Bearbeiten**) verändert das Modell auf dem Bildschirm, die *Arbeitskopie*. Die Datei auf dem Datenträger bleibt unangetastet und kein Werkzeug speichert etwas. **Export** schreibt die Arbeitskopie; Bearbeitung und Export arbeiten also zusammen. *Zurück zur Datei* macht alles rückgängig. Nach einem Werkzeug zeigt das Panel Größe und Dreieckszahl vorher und nachher (bei Formänderung auch zwei kleine Bilder). Eine neu geschriebene 3MF enthält keine Slicer-Daten (aufgemalte Farben, Profile, Platten); 3MF-Dateien werden nur gelesen.

- *GLB, komprimiert (unter einer Größe)* im Export: Hauptweg, eine Datei so klein zu machen, dass Orca sie in einem Tab öffnen kann. Zielgröße (Standard 45 MiB), maximale Texturgröße und Genauigkeit wählen. Vertices werden zusammengeführt und neu geordnet, Positionen, Normalen und Farben mit weniger Bits gespeichert, Daten mit meshopt gepackt (`EXT_meshopt_compression`, von Viewer und Orca lesbar) und Texturen kleiner neu kodiert (JPEG, bei Transparenz PNG), bis die Datei passt. Das Panel meldet *Ziel erreicht* oder *nicht erreichbar* mit Vorschlägen. Ein Worker mit Fortschrittsanzeige und Abbrechen-Schaltfläche hält die Seite bedienbar. Punktwolken werden analog gepackt; *Punkte entfernen, wenn das Ziel es braucht* dünnt sie aus (mit Warnung; Gaussian-Splat-Dateien behalten nur farbige Punkte, keine Splat-Formen).
- *Lage und Größe*: **Einheit** (Umrechnen erhält reale Größe, *Festlegen* bestimmt nur die Bedeutung von Zahlen in Dateien ohne Einheit), **Ursprung** (*Mitte auf 0*, *Mitte auf den Boden*, *Auf den Boden*, *Ecke auf 0*), *Skalieren ×*, *Drehen um 90°* um X, Y oder Z, **Spiegeln** und **„Oben ist“ ins Modell übernehmen**.
- *Teile*: *Ausgeblendete Teile entfernen*, *Gewähltes Teil entfernen* (in der Ansicht anklicken), *Sichtbare Teile zusammenführen* (ohne Texturen in einem Netz).
- *Netz vereinfachen*: auf einen Anteil an Dreiecken *Vereinfachen* (*Genauigkeit*: *Vorsichtig*, *Normal*, *Ziel erreichen*; optional *Ränder behalten*) mit Vorher-/Nachher-Bildern und *Netz prüfen* (Löcher, Non-Manifold-Kanten, inkonsistente Orientierung, degenerierte Dreiecke, getrennte Stücke, Volumen eines geschlossenen Netzes). Die Prüfung zählt nur; sie repariert nichts.

Gemessen mit synthetischen Testdateien (`dev/make_big.mjs`, `dev/measure-compress.mjs`; Chrome auf Apple Silicon, Speicher des gesamten Browsers): Eine GLB mit 221 MB (3,2 Millionen Dreiecke, drei PNG-Texturen mit 4096 × 4096) wurde in 6,6 s auf **8,8 MB** verkleinert (Spitze 2,5 GB, davon 2,0 GB für das Laden des Modells) und öffnet erneut in 0,2 s. Eine Splat-ähnliche PLY mit 218 MB und 3,2 Millionen Punkten wurde in 1,8 s auf **17,7 MiB** verkleinert (auf 12 MiB ausgedünnt: 2,8 Millionen Punkte, 6,3 s). Die Reduktion der 3,2 Millionen Dreiecke auf 30 % dauerte 3,0 s; die Netzprüfung 1,2 s.

## Genauer hinsehen (0.7.0)

![Eine GLB-Tischszene entlang X geschnitten, mit fünf Teilen in der Liste und geöffnetem Schnittregler](docs/images/section-inspection.png)

*Schnitt* öffnen, **X**, **Y** oder **Z** wählen und *Lage* verschieben, um das Modell in unterschiedlichen Tiefen zu untersuchen. *Seite wechseln* zeigt die andere Hälfte.

- **Darstellung**: Original, einfarbig grau, Normalen, **Röntgen** (durchsichtig), **Matcap**, *Facettiert* und *Vertexfarben*. Deckkraft, Schnitt und Rückseiten funktionieren mit allen Varianten.
- **Messen** hat vier Arten (Schaltfläche *Messen* oder `M`): Abstand zwischen zwei Punkten, **Winkel** am zweiten von drei Punkten, **Kreisdurchmesser** aus drei Punkten am Rand eines runden Lochs oder einer Scheibe sowie **Kantenlänge** (nahe einer Kante anklicken). Ergebnisse in den dateieigenen Achsen und Einheiten.
- **Measure+** (0.24.0 / STEP 0.22.0): Messungen bleiben erhalten. Jede hat eine Beschriftung an ihrer Linie (Wert, Name); der mit der ersten Messung erscheinende Tab *Messungen* listet sie (umbenennen, färben, ausblenden, löschen, Punkt durch Ziehen der Markierung oder *Neu setzen* ändern). **Kette** misst mehrere Punkte nacheinander (Teilstrecken, Summe, bei geschlossener Kette Fläche); zwei angehakte Messungen werden verglichen (Differenz, Verhältnis), *Als Text kopieren* / *Als CSV kopieren*, Beschriftungen erscheinen auch in gespeicherten Bildern (außer bei transparentem Hintergrund), und *Datei schließen* nennt sie. Tests: `shared-measure-store.test.mjs` (bekannter Würfel, 3-4-5-Dreieck, 3 × 4-Rechteck) und `dev/e2e-measure.mjs`.
- *Gewähltes Teil zeigen*: `F` zoomt zum ausgewählten Teil (oder zeigt alles); Doppelklick auf ein Teil wählt es aus und zoomt dorthin. Im Menü *Blick* gibt es *Alles zeigen* (`R`) und *Gewähltes Teil zeigen* (`F`); `I` zeigt nur das ausgewählte Teil, `Shift+I` wieder alle.
- *Auseinander* zieht Teile der Szene auseinander (nur Ansicht; exportierte Kopien haben die Teile immer an ihrer Position). *Gewähltes Teil* macht ein Teil durchsichtig.
- **Teileliste**: verschachtelte Szenengruppen sind eingerückt. Der Filter (ab vier Teilen) sucht in Namen, **Materialnamen** und **Farbe** (`#rrggbb`).
- **Stückliste und CSV**: Gleiche Gruppenpfade, Namen, Netzzahlen und Maße werden gruppiert. *Stückliste speichern (CSV)* enthält Gruppenpfad, Name, Menge, die drei Kantenlängen der achsenparallelen Box und die Einheit. *Sichtbare Teile* berücksichtigt Ausblenden, Isolierung und den Größenfilter. Die Suche filtert die angezeigte Tabelle. Die Tabelle und 3D-Exporte enthalten auch nach Größe ausgeblendete Teile.
- **Gewicht schätzen**: Teil auswählen und eine Materialdichte wählen. Die Karte schätzt die Masse bei bekanntem Volumen eines geschlossenen Netzes und bekannter Einheit.
- **Netzfehler lokalisieren**: Im Tab *Bearbeiten* offene Kanten orange und nicht-mannigfaltige Kanten violett markieren. Teil, Fehlertyp und Kantennummer auswählen, um zur Stelle zu springen. PNG-Bilder enthalten die Markierungen. Übersprungene Teile und unvollständige Kantenlisten werden angezeigt.
- **Passung** (im Tab *Teile*): *Überschneidungen suchen* prüft jedes Paar sichtbarer Teile und listet die Paare auf, die ineinanderstecken, die größten zuerst, mit gemeinsamem Volumen und ungefährer Tiefe; ein Klick auf ein Paar wählt beide Teile aus und zeigt den gemeinsamen Körper rot. Die Prüfung läuft nur auf Wunsch, im Hintergrund, und lässt sich abbrechen. Sie weiß nicht, was gewollt ist (eine Schraube im Gewinde steht auch in der Liste), sie braucht geschlossene Netze (nicht prüfbare Teile werden genannt), und Überschneidungen, die nicht tiefer sind als die Netzgenauigkeit einer runden Fläche, stehen getrennt als zu klein für eine Aussage. Gemessen wird das Netz, nicht die exakte Fläche.

  ![Die Karte Passung nennt ein Paar, Wanne und Deckel, mit 84,5 mm³ gemeinsamem Volumen; der Rand des Deckels, der in der Wanne steckt, ist in der Ansicht rot](docs/images/fit.png)

- **3D-Druckprüfung** (unter *Info*): Wandstärken unter einem Mindestwert in Millimetern stichprobenartig finden oder Überhänge und Netzgeometrie für eine Baurichtung prüfen. Beide Modi beziehen ausgeblendete Teile ein. Der [Prüfleitfaden](docs/deviation-test.md#print-inspection) beschreibt Grenzen und Teilergebnisse.
- **Details**: *Wasserdicht*, *Volumen* und *Oberfläche* erscheinen kurz nach dem Laden eines Modells (bis 500.000 Dreiecke); *Kennzahlen kopieren* legt die Zeilen als Text in die Zwischenablage (keine Modelldaten).
- **Laden**: Eine abgelegte Datei über 4 MB wird in Stücken gelesen; die Meldung zeigt den Fortschritt und **Abbrechen** stoppt das Lesen. Gemessene Speicherspitzen mit synthetischen 200-MB-Dateien (Chrome auf Apple Silicon, ganzer Browser): GLB mit 221 MB 1,9 GB, Punktwolken-PLY mit 218 MB 1,8 GB, Ladezeit 2–3 s.
- **3MF aus Bambu Studio und Orca Slicer**: Mit einem Filament bemalte Dreiecke (`paint_color`, als Ganzes bemalt) erscheinen in dessen Farbe; feinere Bemalung (ein Dreieck in kleinere Bereiche unterteilt) wird in einem Hinweis gezählt und behält die Teilfarbe.
- **Startseite**: erläutert die Formate und bietet erzeugte Beispiele (Tischszene, Torus, Punktwolke).

## Weitere Formate (0.10.0)

- **FBX** (`.fbx`, ASCII und binär 7.x) über den nur für FBX-Dateien geladenen Loader von three.js: Netze, Materialien, eingebettete Texturen, Animation. Der Loader ignoriert Einheit und Hochachse; der Viewer liest sie aus den globalen Dateieinstellungen (Einheit `cm`, wenn nicht angegeben) und setzt *Oben ist* entsprechend. Nur namentlich referenzierte Bilder (separate Dateien) kann ein Plugin nicht abrufen und lässt sie weg; eingebettete Bilder sind Aufgabe des Loaders und wurden **nicht getestet** (kein Beispiel enthält eines). Nur mit erzeugten ASCII- und Binärdateien getestet, nicht mit Dateien aus Autodesk, Blender oder Maya. Eine seltene Datei mit X nach oben wird mit Y nach oben angezeigt; *Oben ist* von Hand wählen.
- **PCD** (`.pcd`, ASCII und binär; three.js' Loader unterstützt auch `binary_compressed`, hier nicht getestet) und **XYZ** (`.xyz`, Text: `x y z` oder `x y z r g b`, 0–255 oder 0–1, Kommentare und eine Kopfzeile werden übersprungen): Punktwolken mit Farben.
- **G-Code** (`.gcode`): Werkzeugweg als Linien, nach Höhe gefärbt (blau am Bett, rot oben), mit **Bögen** (`G2`/`G3` mit `I`/`J` oder `R`, helikales `Z`), absoluten und relativen Bewegungen (`G90`/`G91`, `M82`/`M83`), `G92`, `G20`/`G21`, `G28`. Extrusionsbewegungen sind ein Teil, Leerfahrten ein zweites, anfangs verborgenes Teil (in der Teileliste einschalten). **Den Tab *Schichten* für Regler und Leerfahrten-Schalter verwenden.** Der Regler setzt einen Z-Höhenschnitt als Bruchteil der erkannten Schichtzahl, wählt keine exakt gespeicherten Schichten; variable Schichthöhen können ungenau übereinstimmen. Eine Datei ganz ohne Extrusion (CNC, Laser, Plotter) zeigt ihre Bewegungen als sichtbares Teil. Nicht gelesen: Werkzeugwechsel, Firmware-Rückzug, Temperaturen, Bögen in XZ-/YZ-Ebene (gerade gezeichnet, in Hinweis gezählt). Bis zu 4 Millionen Segmente werden gezeichnet (ein Hinweis nennt ein abgeschnittenes Druckende); eine synthetische 60-MB-Datei mit kleinen Bögen, die nach etwa 13 MB die Grenze erreicht, lud in 1,0 s bei 430 MB JavaScript-Heap, ganzer Browser höchstens 1,5 GB (Headless-Chrome, M1 Max, `dev/make_big.mjs`; Reader arbeitet in 150-ms-Abschnitten). Die Filamentlänge ist der Netto-Vorschub der E-Achse (Rückzug und Aufhebung gleichen sich aus). Die Grenzen sind die der Extrusionsbewegungen. Kein Export des Werkzeugwegs. Bambu-`.gcode.3mf` und binäres `.bgcode` werden nicht gelesen.
- **USD/USDZ wird weiterhin nicht angezeigt.** Der USD-Loader von three.js liest nur Text-USD; für binäres USD (`.usdc`, in fast jeder USDZ enthalten) liefert er eine leere Szene, die also nichts zeigen würde. Ein Hinweis nennt, wenn die Datei `.usdc` enthält.

## glTF in weiteren Formen (0.9.0)

- **Draco**: GLB oder `.gltf` mit `KHR_draco_mesh_compression` öffnet; der Decoder (etwa 250 KB WebAssembly) wird nur für solche Dateien geladen. Im echten Orca-Frame geprüft.
- **KTX2-Texturen werden nicht unterstützt.** Der dafür nötige Basis-Decoder erstellt Funktionen zur Laufzeit, was Orcas Plugin-Frames verbieten (Content-Security-Policy ohne `unsafe-eval`; im echten Frame geprüft: Decoder versagt dort). Eine GLB mit KTX2-Texturen öffnet **ohne diese Texturen** mit einem Hinweis; sofern für eine Textur PNG oder JPEG als Fallback existiert, wird dieser genutzt. Texturen zur Anzeige in PNG oder JPEG umwandeln.
- **`.gltf` mit separaten Dateien**: `.gltf` samt Dateien (mehrere auf einmal oder Ordner) ablegen oder über *Datei wählen …* mehrere Dateien markieren bzw. *Ordner wählen …*. Pfade wie `textures/a%20b.png` werden unterhalb des `.gltf`-Ordners aufgelöst; eine flache Auswahl wird nach Dateinamen zugeordnet. Ein fehlender Puffer erzeugt einen Fehler mit Dateiname; ein fehlendes Bild lässt die Oberflächen ohne Textur, mit Hinweis. Namen werden ohne Beachtung von Groß-/Kleinschreibung zugeordnet; bei doppelten Dateinamen in einer flachen Auswahl wird nicht geraten. `.gltf` mit meshopt-Kompression öffnet ebenfalls (Fallback-Puffer nicht nötig). Für ein erneut geöffnetes Panel wird allein die `.gltf` behalten, eine `.gltf` mit separaten Dateien also nicht.
- **Aufwandsprüfung**: Vor dem Dekodieren von GLB oder glTF schätzt der Viewer dekodierte Geometrie, Texturspeicher, Dreiecke und Punkte. Die Warnung fasst die neue Datei, geladene Modelle und noch auslaufende Decoder zusammen. Sie erscheint über 256 MiB geschätzter glTF-Geometrie, 1,5 GB geschätztem Texturspeicher, 20 Millionen Dreiecken oder 10 Millionen Punkten. Zusammen über 1,5 GiB dekodierter glTF-Geometrie lehnt der Viewer das Laden ab. glTF-Begleitdateien zählen zur Dateigrößengrenze.

## Gaussian Splats (0.8.0)

Eine PLY im Layout der Trainingswerkzeuge (`f_dc_*`, `opacity`, `scale_*`, `rot_*`), eine `.splat` oder `.spz` öffnet als **Splats**: weiche, blickrichtungsabhängige Ellipsoide, gerendert mit [Spark](https://github.com/sparkjsdev/spark) (MIT, nur beim Öffnen solcher Dateien geladen). Die Auswahl *Zeigen als* im Abschnitt *Punkte* wechselt zu einfachen farbigen **Punkten** und zurück; die Wahl bleibt gespeichert.

- **Was mit Splats funktioniert**: Umkreisen, Einpassen, Hintergrund, Raster und Achsen, Größe und Grenzen, Größenregler für *Punkte* (bei Punktdarstellung) und **Export** farbiger Punkte (PLY, GLB, OBJ, komprimierte GLB; PNG zeigt Splats im Splat-Modus). **Nicht an den Splat-Formen**: Schnittebenen, Messen, Darstellungsmodi und Teileliste wirken auf die bei Splat-Darstellung verborgenen Punkte; dafür *Zeigen als: Punkte* wählen. Ein **Werkzeug** (Transformieren, Teile, Reduzieren …) ändert die Punkte; Splats werden mit Hinweis ausgeschaltet, die Punkte bleiben; zum erneuten Anzeigen der Splats die Datei erneut öffnen. Kopien entstehen stets aus den Punkten, nie aus Splat-Formen (bei komprimierter GLB steht dies dabei).
- **Farben und Positionen**: Für Punkte wird nur die Grundfarbe (Kugelharmonischen-Term 0. Grades) genutzt; blickrichtungsabhängige Farbe höherer Grade rendert nur der Splat-Renderer. Punkte aus `.splat` oder `.spz` werden über Spark gelesen, das Positionen als 16-Bit-Gleitkommazahlen speichert: etwa 3 cm bei 50 m Entfernung vom Ursprung; eine Koordinate über 65.504 bleibt nicht erhalten. PLY-Splat-Dateien behalten exakte Positionen.
- **Grenzen**: Gemessen mit synthetischen Splat-PLYs in Headless-Chrome auf einem M1 Max (`dev/make_big.mjs`): 1 Million Splats (68 MB) laden in 0,5 s, Splats nach weiteren 0,2 s fertig; 3 Millionen Splats (204 MB) laden in 1,4 s, Splats nach weiteren 0,5 s fertig, JS-Heap ca. 400 MB; dieselbe Szene als 96-MB-`.splat` lädt in 0,7 s (JS-Heap 254 MB, ganzer Browser höchstens 1,6 GB). `.spz` nur mit 12.000 Splats gemessen. Oberhalb von Orcas Tab-Grenze (50 MiB, für jedes Format) Datei in die Ansicht ziehen oder über *Andere Datei öffnen …* öffnen.
- **In Orcas Frame**: Im echten Plugin-Frame geprüft (`orca plugin dev reload`, macOS): Spark startet unter dessen Content-Security-Policy (WebAssembly ja, kein `eval`); `orca plugin logs` zeigt eine Zeile `model-viewer-3d-splat` mit `"state":"on"` oder `"state":"failed"`. Scheitert Spark bei PLY, bleiben die Punkte mit Begründung in den Details; `.splat` und `.spz` werden durch Spark gelesen, ohne Spark lassen sie sich also nicht öffnen (Meldung, kein Hängen; Renderer hat 90 s).
- **Nicht unterstützt**: `.ksplat`, Formate `.sog`/`.pcsogs` und `.rad`, Kugelharmonische höherer Grade in Punkten sowie Splat-Formen in exportierten 3D-Kopien (exportierte PNG zeigt Splats bei eingeschaltetem Splat-Modus).

## Studio-Look (0.11.0)

Das Menü *Studio* (Taste `L` schaltet es ein und aus) macht die Ansicht zum kleinen Fotostudio für Produktbilder und Drehtellerfilme. *Original (wie bisher)* ist Standard und lässt alles wie vorher. Voreinstellungen: *Produkt auf Weiß*, *Dunkles Studio*, *Grauer Verlauf*, *Weiches Tageslicht*; jeder Wert ist änderbar (dann heißt der Look *Eigene Einstellung*) und wird gespeichert; *Look zurücksetzen* (oder *Alles zurücksetzen*) kehrt zum Original zurück.
- **Hintergrund** (oben im Menü *Studio*, stets verfügbar, `B` schaltet weiter): Orca-eigen, weiß, Verlauf, transparent (als Schachbrett; PNG behält Alpha) oder eigene Farbe.
- **Boden mit weichem Schatten**: unsichtbarer Boden am tiefsten Modellpunkt, der ausschließlich Schatten auffängt (Schatten des Hauptlichts und ein breiter weicher von oben), Stärke einstellbar. In transparenter PNG bleibt Schatten als Teiltransparenz erhalten.
- **Lichter**: Haupt-, Aufhell- und Kantenlicht mit Stärke, Seitenwinkel und Höhe; *Spiegelungen* aus einem prozeduralen Fotostudio-Raum (kein Bild geladen, nichts aus dem Netz), damit Metall und glänzende Materialien passend aussehen; **Belichtung** und *Tonwert-Abbildung* (neutral, ACES, AgX).
- **Kamera**-Voreinstellungen für Produktaufnahmen (3/4-Ansicht, Front, oben, Hero) und **Drehteller** (Modell rotiert unter festen Lichtern, Start/Stopp, Geschwindigkeit in Grad pro Sekunde).
- **Export**: PNG wie angezeigt, 2× oder 4× der Ansicht (oder 1920 / 3840 px) und WebM-Drehtellerfilm (Länge 4/8/15 s, Größe wie angezeigt, 1280 oder 1920 px) nutzen den Studio-Look.
- **Geschwindigkeit**: Schatten und Reflexionen gibt es nur bei eingeschaltetem Look. Netze bis 1 Million Dreiecke zeichnen ihren Schatten jedes Bild neu, bis 3 Millionen nur bei Änderungen (Hinweis), darüber und bei Punktwolken/Splats kein Schatten (Hinweis). *Qualität* niedrig/hoch bestimmt Größe und Weichheit der Schattenkarte. Gemessen (Headless-Chrome, Apple-GPU, UV-Kugel): 0,49 / 1,21 / 2,25 Millionen Dreiecke in 1,3 / 2,0 / 1,5 ms pro Bild im Originallook, 0,9 / 0,9 / 1,3 ms im Studio-Look (siehe `dev/e2e-studio.mjs --perf`; die Werte sind gebündelte Bilder, keine Bildschirmwiederholrate).

**Orcas eigener Hinweis.** Bei Dokumenten über 16 MiB zeigt Orca „Large file – may take a moment“ über der Ansicht dauerhaft an; das Plugin kann ihn nicht ausblenden (Prüfung im Orca-Editor-Frame, nicht im Plugin).

**Teilinformationen.** Teile auswählen (Klick, Ctrl/Cmd-Klick, Shift-Klick in der Liste, Esc hebt Auswahl auf): Teilekarten (*Bauteilinformationen*, *Maße*, *Volumen*; unter 1200 px im Tab *Teile*) und eine Anzeige in der Ansicht geben Größe, Dreieckszahl und Anteil am Modell an. *Mehr zum Teil* ergänzt Oberfläche, Volumen, Netzprüfung, Material, Position und Instanz; zwei Teile zeigen außerdem den Abstand zwischen ihnen. *Messen > Teile* misst den Abstand zweier Teile in der Ansicht.

**Schließen.** Das ✕ an der Datei in der Karte *Dateien* (*Datei schließen*) leert die Ansicht und kehrt zur Startseite zurück; es fragt vorher und vergisst die gespeicherte letzte Datei.

## Tastatur

| Taste | Aktion |
| --- | --- |
| `R` | alles zeigen (Ansicht zurücksetzen) |
| `1` bis `8` | Ansichten: isometrisch, vorne, hinten, links, rechts, oben, unten, Hero (jeweils das ganze Modell) |
| `W` / `T` / `G` / `B` | Oberfläche oder Netz / Texturen / Raster / Hintergrund |
| `M`, `Esc` | messen, Messmodus verlassen |
| `L` | Studio-Look an oder aus |
| `F` / `I`, `Shift+I` | zum ausgewählten Teil zoomen / nur dieses zeigen, alle zeigen |
| `E` | Exportabschnitt öffnen |
| `P` | Panel ein- oder ausblenden |
| `Esc` | schließt auch die Ablageseite, wenn ein Modell auf dem Bildschirm ist |
| `+` / `-`, Pfeiltasten | zoomen, verschieben (bei fokussierter Ansicht) |

Tastenkürzel werden beim Tippen im Teilefilter ignoriert. Schnittebene und Messung nutzen die dateieigenen Achsen.

## Installation

Siehe die [Versionshinweise zu 0.42.0](docs/releases/0.42.0.md).

Veröffentlichte Versionen sind die Git-Tags `v<version>` von [https://github.com/LifeGood-acc/model-viewer-3d](https://github.com/LifeGood-acc/model-viewer-3d). Orcas Community-Plugin-Verzeichnis listet öffentliche Repositories mit dem Thema `orca-plugin` (Community-Plugins werden nicht vom Orca-Team geprüft). Einen Checkout direkt ausprobieren: `orca plugin dev load <folder>`.

In Orca **Einstellungen → Plugins** öffnen, **3D Model Viewer** finden, Zugriff prüfen (keiner), installieren und aktivieren. Dann in der Dateiansicht eine `.glb`, `.gltf`, `.ply`, `.obj`, `.stl`, `.3mf`, `.splat`, `.spz`, `.fbx`, `.pcd`, `.xyz`, `.gcode` oder `.blend` anklicken. Textformate (`.obj`, ASCII-`.ply` und `.stl`) und Binärformate öffnen beide im Viewer; der Ansichtsumschalter am Tab (**3D Viewer**, **3D Viewer (text)** für Textformate, **Source**) wechselt zum Rohtext. Für STEP-CAD-Dateien siehe das Begleitplugin [**STEP Viewer 3D**](https://github.com/LifeGood-acc/step-viewer-3d).

## Datenschutz und Sicherheit

- **Eine Datei bleibt auf diesem Computer.** Die letzte abgelegte Datei (bis 200 MiB) bleibt in der plugin-eigenen IndexedDB, damit sie bei erneut angezeigtem Panel zurückkehren kann; nichts wird irgendwohin gesendet. *Datei schließen…* (fragt vorher) löscht sie, Entfernen des Plugins entfernt dessen Speicher.
- **Kein Netzwerk.** Der Code macht keine Netzwerkanfragen, alles Nötige ist im Plugin enthalten: three.js, fflate, meshoptimizer, Manifold (nur für die Überschneidungsprüfung geladen), Spark (nur für Splat-Dateien geladen) und Draco-Decoder (nur für Draco-Dateien); Liste mit Versionen in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Auch Orcas Frame-Regel erlaubt nur plugin-eigene Dateien. Ein Test (`orca plugin test`) scheitert, wenn Viewer-eigener Code (außer für die mitgelieferte Datei `manifold.wasm`) `fetch`, `XMLHttpRequest`, `WebSocket`, `eval` nutzt oder eine externe URL nennt.
- **Keine Berechtigungen.** Das Plugin fordert keine Fähigkeiten an. Orca gibt dem Editor nur die Bytes der geöffneten Datei, nie einen Pfad oder das Dateisystem.
- **Das Original wird nie beschrieben.** Der Viewer bietet nur Kopien an, und nur über Orcas Speicherdialog nach einem Klick (`files.saveAs`, keine Berechtigung erforderlich).
- Modelle sind nicht vertrauenswürdige Eingaben: defekte, leere, abgeschnittene Dateien oder Dateien mit nicht endlichen Werten zeigen eine Meldung statt einer leeren oder abgestürzten Ansicht.

## Grenzen

- **Orcas Dateigrößengrenze.** Orca übergibt einem benutzerdefinierten Editor Dateien nur bis **50 MiB** für jedes Format (Text und binär gleichermaßen; im Orca-Fenster gemessen: binäre STL mit 45 MB öffnet, eine mit 54,9 MB wird mit „File too large: 54.9MB exceeds 50MB limit“ verweigert). 64 MiB gehören zum Speicherdialog (Kopie bis 64 MiB speicherbar), nicht zum Tab. Eine größere Datei wird keinem Plugin übergeben; dieser Viewer kann dafür also keine Meldung zeigen. Orca zeigt seine eigene Meldung „File too large“. Ein Plugin kann die Grenze nicht ohne den umfassenden Dateizugriff eines vertrauenswürdigen Workers anheben, den dieses Plugin bewusst nicht anfordert. **Abgelegte oder gewählte Dateien** (siehe „Ohne Datei öffnen“) sind nicht durch Orca begrenzt. Andernfalls ein kleineres oder reduziertes Modell exportieren: Für glTF verkleinert `gltfpack -cc` (meshopt-Kompression) eine Datei typischerweise um ein Mehrfaches und sie öffnet hier weiterhin.
- Dekodieren blockiert den Editor kurz: in Chrome auf Apple Silicon gemessen, OBJ mit 79 MB 1,2 s und PLY mit 204 MB 1,8 s.
- Eine Textur pro Material wird angezeigt; glTF-Erweiterungen über Kern-PBR hinaus (Klarlack, Transmission und weitere) werden so gezeichnet, wie three.js sie unterstützt. Meshopt- und Draco-komprimierte glTF öffnen; KTX2-Texturen werden nicht unterstützt (siehe *glTF in weiteren Formen*).
- Keine Bearbeitung des Originals: Bearbeiten ändert eine Arbeitskopie, die nur Export schreibt. Messen funktioniert auf Dreiecksflächen (nicht auf Punktwolken).
- Nur Desktop-App (`frame: isolated`); im Browser-Client öffnet die Datei im normalen Editor.

## Entwicklung

Das Plugin läuft ohne Build-Schritt. Für Node-Tests Node.js 20 oder neuer und Python 3 für erzeugte Testdateien verwenden:

```sh
npm ci
npm test
```

Die browserbasierten Entwicklungstests verwenden die Playwright Chromium Headless Shell, nicht die installierte Google-Chrome-Anwendung. Vor diesen Tests installieren:

```sh
npx playwright install chromium-headless-shell
```

Orca-spezifische Befehle benötigen die Orca-Desktop-CLI.

```sh
orca plugin validate . --json && orca plugin check . --json && orca plugin test . --json
python3 dev/make_samples.py                  # samples/ erzeugen (synthetische Modelle, Standardbibliothek; von Git ignoriert)
node dev/e2e-export.mjs                      # alle Formate in Chrome exportieren und die Kopien erneut öffnen (Playwright Chromium Headless Shell nötig)
node dev/e2e-compare2.mjs                    # Stufe 2: Schnitt auf beiden, Darstellung von B, Überlagerung (Playwright Chromium; gleiche Regeln)
node dev/e2e-compare.mjs                     # A/B-Vergleich: nebeneinander, gekoppelte Kameras, Einheiten, Freigabe von B (Playwright Chromium Headless Shell nötig; sonst Status 1)
node dev/make_big.mjs /tmp/big 140 3.2          # große synthetische Dateien für Messungen (nie eingecheckt)
node dev/measure-compress.mjs /tmp/big/big.glb 45   # Zeit, Speicher und Größe von „GLB, komprimiert“ (oder --tool=decimate|check|merge)
npm ci && npm run build                      # editor/vendor aus fixierten npm-Paketen neu bauen (package-lock.json); Ergebnis muss den eingecheckten Dateien entsprechen
npm run verify-build                         # dasselbe in temporärem Ordner, Vergleich mit editor/vendor (auch: node dev/vendor.mjs --check, offline)
sh dev/privacy-check.sh                      # keine privaten Daten in Dateien oder gesamter Git-Historie (0 Befunde erwartet)
dev/orca-smoke.sh                            # alle Beispiele im echten Orca öffnen (Plugin muss geladen sein); scheitert, wenn ein Editor nicht erscheint
python3 dev/harness_server.py &              # Editor im normalen Browser ausprobieren, ohne Orca
node dev/fuzz.mjs 40 1                       # Fuzz-Test (benötigt Google Chrome)
# http://127.0.0.1:8765/h/index.html?file=<absolute path to a model>&lang=de&theme=dark&act=l-color
```

`dev/fuzz.mjs` übergibt zufällig beschädigte Kopien der Beispiele an den Viewer in Chrome und prüft, dass jede als Bild oder Meldung endet, ohne unbehandelten Fehler und ohne Hängenbleiben. `editor/lib.js` enthält die reine Logik (Texte, Formate, 3MF-Inspektion, Ansichten, Schnitt, Messen) mit Unit-Tests; `editor/viewer.js` ist die three.js-Ansicht. `editor/vendor/` enthält Drittanbieter-Code, siehe [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Lizenz

MIT, siehe [LICENSE](LICENSE). **Mitgelieferte Bibliotheken sind nicht alle MIT:** three.js, fflate, meshoptimizer und Spark sind MIT, der Draco-Decoder und Manifold **Apache-2.0**. Die genauen Versionen und Lizenzen (Draco-Decoder in Version 1.5.6; alle Rust-Crates in Sparks WebAssembly haben freizügige Lizenzen und sind mit ihren Lizenzen aufgelistet; die Hinweise nennen den geprüften und ungeprüften Umfang) stehen in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Support

Fehler und Wünsche: [GitHub-Issues](https://github.com/LifeGood-acc/model-viewer-3d/issues). Bitte keine privaten Modelle anhängen; eine Beschreibung oder ein erzeugtes Beispiel genügt.
