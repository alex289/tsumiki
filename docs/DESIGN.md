# Tsumiki – Design

Schlicht im Stil von shadcn/ui: neutrale Zinc-Töne, eine Akzentfarbe, Geist als Schrift. Die Mockups unter `docs/mockups/` sind die Referenz für Layout und Abstände.

## Mockups

| Screen | Screenshot | Quelle |
| --- | --- | --- |
| Board (Desktop) | `screenshots/01-board.png` | `source/Board.html` |
| Issue-Detail | `screenshots/02-issue-und-inbox.png` (links) | `source/Issue.html` |
| Inbox (dunkel, mit offenem Workspace-Menü) | `screenshots/02-issue-und-inbox.png` (rechts) | `source/Inbox.html` |
| Doc-Editor mit Wikilink-Autocomplete | `screenshots/03-doc-editor-und-einstellungen.png` (links) | `source/Doc.html` |
| Einstellungen → Integrationen | `screenshots/03-doc-editor-und-einstellungen.png` (rechts) | `source/Settings.html` |
| Doc-Vorschau mit Mermaid und Skizze (dunkel) | `screenshots/04-inbox-und-doc-vorschau-dunkel.png` (rechts) | `source/DocPreview.html` |
| Todos | `screenshots/05-todos.png` | `source/Todos.html` |
| Board mobil | `screenshots/06-todos-alt-und-board-mobil.png` (rechts) | `source/BoardMobile.html` |

Die Quelldateien sind Mockups in einem Design-Tool-Format (HTML mit Platzhaltern wie `{{accent}}` und einem kleinen Skript am Ende). Sie sind nicht zum Einbauen gedacht, sondern zum Nachschlagen von Struktur, Texten, Farben und Abständen. Umgesetzt wird mit shadcn-Komponenten auf Basis von Base UI und Tailwind.

## Navigation und Bedienung

- Die globale Seitenleiste bleibt beim Seitenwechsel gleich. Unter der Workspace-Auswahl stehen „My issues“, „Inbox“ und „Todos“. Der Projektumschalter bündelt die Projekte. „Board“, „Issues“ und „Docs“ bleiben darunter direkt erreichbar.
- Am Desktop wechselt die Schaltfläche neben dem Logo oder Strg+B (macOS ⌘B) zwischen der vollständigen Seitenleiste und der Symbolleiste mit Tooltips. In Eingabefeldern bleibt das Kürzel inaktiv. Der Browser merkt sich Breite und Ansicht.
- Den rechten Rand der Seitenleiste ziehen oder mit den Pfeiltasten verschieben. Pos1 und Ende wählen die kleinste und größte Breite. Doppelklick oder Eingabe stellt die Standardbreite wieder her.
- „Docs“ öffnet die Projektdateien im Hauptbereich. Im Editor steht der kompakte Dateibaum bei den Dokumentdetails. Die Verknüpfung „Docs“ im Header führt zurück zur Übersicht.
- „Settings“ enthält die Bereiche „Account“, „Notifications“, „Workspace“ und „Integrations“. Ein Strich in Akzentfarbe markiert den aktuellen Bereich. „Sign out“ liegt im Kontomenü, mobil unter „More“.
- Umschalter für Ansichten und Filter haben eine gemeinsame Fläche in z100 mit 2 px Innenabstand. Das ausgewählte Segment hat eine eigene Rundung und eine Fläche in z0.
- Umschalt+D wechselt zwischen Hell und Dunkel. In Eingabefeldern bleibt das Kürzel inaktiv. Die Einstellung „System“ lässt sich im Profil wählen.
- Fälligkeit und absolute Erinnerungen haben ein Datumsfeld mit Kalender-Popover. Das Datum lässt sich auch als `YYYY-MM-DD` eingeben. Die Pfeiltaste nach unten öffnet den Kalender.
- Uhrzeiten lassen sich als `HH:MM` oder mit vier Ziffern eingeben. Die Uhr oder die Pfeiltaste nach unten öffnet die Auswahl für Stunden und Minuten. „Set“ übernimmt die Uhrzeit.
- „Create workspace“ öffnet im Workspace-Menü und unter „Settings“ denselben Dialog. Beim Abbrechen bleibt die aktuelle Seite erhalten.

## Farben

shadcn mit Basisfarbe Zinc. Die Mockups nutzen diese Skala, im Dark Mode gespiegelt:

| Token | Hell | Dunkel | Verwendung |
| --- | --- | --- | --- |
| z0 | `#FFFFFF` | `#09090B` | Seitenhintergrund, Karten |
| z50 | `#FAFAFA` | `#111113` | Seitenleiste, Hover, hervorgehobene Zeilen |
| z100 | `#F4F4F5` | `#1C1C1F` | aktive Navigation, Segmented Controls |
| z200 | `#E4E4E7` | `#27272A` | Rahmen |
| z300 | `#D4D4D8` | `#3F3F46` | Trenner, inaktive Prioritätsbalken |
| z500 | `#71717A` | `#A1A1AA` | Metatexte, Keys |
| z600 | `#52525B` | `#A1A1AA` | Sekundärtext |
| z700 | `#3F3F46` | `#D4D4D8` | Icons, Buttontexte |
| z900 | `#18181B` | `#FAFAFA` | Haupttext, Primärbutton |

**Akzent:** `#5B5BD6`, verwendet für aktives Projekt, Badges, Fokus, „via MCP“ (Hintergrund Akzent mit 12 % Deckkraft, Text `#3730A3` hell bzw. `#C7C7FF` dunkel). Sparsam einsetzen.

**Status-Kategorien:**

| Kategorie | Farbe | Icon |
| --- | --- | --- |
| Backlog | `#A1A1AA` | gestrichelter Kreis |
| Todo | `#71717A` | Kreis |
| In Progress | `#D97706` | halb gefüllter Kreis |
| Review (eigener Status, Kategorie In Progress) | Akzent | drei Viertel gefüllt |
| Done | `#16A34A` | gefüllter Kreis mit Haken |

**Labels:** Punkt in der Labelfarbe in einem neutralen Chip. Beispiele aus den Mockups: docs `#0D9488`, auth `#E5484D`, connector `#D97706`, core `#71717A`.

**Überfällig:** `#DC2626`.

## Typografie

- Geist für die UI, Geist Mono für Issue-Keys, Code und Tastenkürzel
- Größen: 14 px Standard, 13 px kompakt (Buttons, Tabellen), 12 px Metatexte, 15 px Fließtext in Docs und Issues, 24–28 px Seitentitel
- Seitentitel mit `letter-spacing: -0.02em`, Gewicht 600

## Formen und Abstände

- Radien: 6 px kleine Buttons, 8 px Buttons und Inputs, 10 px Karten und Menüs, 12 px Panels
- Rahmen 1 px in z200, Schatten nur leicht (`0 1px 2px rgba(0,0,0,.04)`), Menüs und Popover etwas stärker
- Seitenleiste standardmäßig 240 px (200–400 px, eingeklappt 64 px), Header mit 14 px vertikalem Padding und Rahmen unten
- Board-Spalten mindestens 208 px, 16 px Abstand

## Komponenten

| Element | shadcn-Komponente |
| --- | --- |
| Workspace-Umschalter, Projekt-Auswahl | DropdownMenu |
| ⌘K, Wikilink-Autocomplete | Base UI Autocomplete, bei ⌘K in einem Dialog |
| Board/Liste, Inbox-Filter, Todo-Bereiche | Tabs bzw. ToggleGroup |
| Labels, Status-Chips | Badge |
| Eigenschaften im Issue | Button (ghost) + Popover |
| Avatare | Avatar |
| Fälligkeit | Popover + Calendar |
| Mobile Menüs | Drawer bzw. Sheet |
| Tooltips für Icon-Buttons | Tooltip |

## Logo

Richtung „T-Block“: vier Blöcke bilden ein T, der untere Block in Akzentfarbe. Dateien in `docs/brand/`:

- `tsumiki-mark.svg` für helle Hintergründe
- `tsumiki-mark-dark.svg` für dunkle Hintergründe
- `tsumiki-app-icon.svg` als App- und PWA-Icon

Wortmarke: „tsumiki“ klein, Geist 600, `letter-spacing: -0.03em`, rechts neben dem Zeichen.
