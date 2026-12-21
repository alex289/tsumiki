# Prompts für Claude Code

## 1. Kickoff (einmal, im leeren Repo)

```
Wir bauen Tsumiki. Lies zuerst CLAUDE.md, docs/SPEC.md, docs/PLAN.md und docs/DESIGN.md vollständig und schau dir die Screenshots in docs/mockups/screenshots an.

Dann:
1. Fasse in wenigen Sätzen zusammen, was du verstanden hast, und nenne Widersprüche oder Lücken, die vor dem Start geklärt werden müssen.
2. Prüfe in den aktuellen Docs, wie man ein TanStack-Start-Projekt anlegt und wie Better Auth, Drizzle mit better-sqlite3 und shadcn/ui damit zusammenspielen. Verlass dich nicht auf dein Gedächtnis.
3. Mach einen Plan für Meilenstein M0 und warte auf mein OK, bevor du Code schreibst.
```

## 2. Meilenstein starten

```
Starte Meilenstein M<N> aus docs/PLAN.md. Halte dich an CLAUDE.md.
Zeig mir zuerst einen kurzen Plan mit der Reihenfolge der Aufgaben, den neuen Tabellen und offenen Fragen. Nach meinem OK arbeite die Aufgaben einzeln ab: umsetzen, Tests schreiben, lint/format/typecheck/test laufen lassen, Aufgabe in PLAN.md abhaken, committen.
```

## 3. Meilenstein abschließen

```
Prüfe jedes Akzeptanzkriterium von M<N> einzeln und belege es (Test, Befehl oder Schritt zum Nachklicken). Lass die E2E-Tests und docker compose up --build laufen. Fasse zusammen, was fertig ist, was offen ist und was du anders gemacht hast als in der Spec.
```

## 4. UI an Mockup angleichen

```
Vergleiche den Screen <Name> mit docs/mockups/screenshots/<Datei> und docs/mockups/source/<Datei>.html. Übernimm Layout, Abstände, Texte und Farben mit shadcn-Komponenten und den Tokens aus docs/DESIGN.md. Prüfe hell und dunkel.
```

## 5. Review vor dem Merge

```
Review die Änderungen seit <Branch/Commit> gegen CLAUDE.md. Achte besonders auf: Workspace-Isolation in jeder Query, Berechtigungsprüfung auf dem Server, Activity Log mit Quelle bei MCP/API-Key, verschlüsselte Secrets, bereinigtes Markdown, Zeiten in UTC. Liste Probleme mit Datei und Zeile auf.
```
