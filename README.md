# Tsumiki – Startpaket für Claude Code

Dieses Paket enthält alles, damit Claude Code Tsumiki umsetzen kann.

| Datei            | Inhalt                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`      | Projektregeln für Claude Code: Stack, Befehle, Struktur, Regeln, Arbeitsweise. Claude Code liest sie automatisch. |
| `docs/SPEC.md`   | Die vollständige Spec                                                                                             |
| `docs/PLAN.md`   | Umsetzungsplan in Meilensteinen M0 bis M8 mit Aufgaben und Akzeptanzkriterien                                     |
| `docs/DESIGN.md` | Farben, Typografie, Komponenten, Screen-Übersicht                                                                 |
| `docs/mockups/`  | Screenshots und Quellen der Mockups                                                                               |
| `docs/brand/`    | Logo als SVG (hell, dunkel, App-Icon)                                                                             |
| `PROMPTS.md`     | Prompts zum Starten und Abschließen von Meilensteinen                                                             |

## So startest du

1. Leeres Repo anlegen, z. B. `tsumiki`, und den Inhalt dieses Pakets hineinkopieren (ohne diese README, die schreibt Claude Code später neu).
2. Committen: `git add . && git commit -m "docs: project spec and plan"`
3. Im Repo `claude` starten und den Kickoff-Prompt aus `PROMPTS.md` einfügen.
4. Pro Meilenstein eine neue Session mit dem Prompt „Meilenstein starten“. So bleibt der Kontext klein.

## Tipps

- Plan-Modus (Shift+Tab) nutzen, damit Claude Code erst plant und auf dein OK wartet.
- Nach jedem Meilenstein selbst durchklicken, bevor der nächste beginnt.
- Wenn du eine Entscheidung änderst, zuerst `docs/SPEC.md` anpassen, dann Claude Code Bescheid geben.
