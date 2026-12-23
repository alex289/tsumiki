# Tsumiki – Umsetzungsplan

Der Plan folgt den vier Phasen der Spec. Phase 1 ist auf die Meilensteine M0 bis M5 aufgeteilt und endet mit der Vorbereitung des MVP-Releases `v0.1.0`. Jeder Meilenstein endet mit einem lauffähigen Stand.

Erledigte Aufgaben werden hier abgehakt.

## Phase 1 · Kern (MVP)

### M0 · Fundament

- [x] TanStack-Start-Projekt mit React, Vite und TypeScript (strict) über die offizielle CLI anlegen
- [x] Tailwind CSS, shadcn/ui (Basisfarbe Zinc), Geist und Geist Mono einrichten, Tokens aus `DESIGN.md` übernehmen
- [x] oxlint und oxfmt mit Skripten `lint`, `format`, `format:check` (oxfmt-Version pinnen)
- [x] Vitest und Playwright mit je einem Beispieltest
- [x] Drizzle mit better-sqlite3, WAL-Modus, Migrationen werden beim Serverstart automatisch angewendet
- [x] Env-Variablen mit zod validieren (`TSUMIKI_URL`, `TSUMIKI_SECRET`, `TSUMIKI_DATA_DIR`, `TSUMIKI_REGISTRATION`, OIDC-Variablen), `.env.example`
- [x] Oberfläche ausschließlich auf Englisch, ohne Übersetzungsschicht
- [x] App-Shell nach Mockup: Seitenleiste, Header, leere Seiten für Board, Todos, Inbox, Docs, Einstellungen
- [x] `GET /api/health`
- [x] Dockerfile (Multi-Stage, amd64 + arm64, läuft nicht als root), `docker-compose.yml` mit Volume `/data`
- [x] GitHub Actions: lint, format:check, typecheck, test, build, Docker-Image

**Fertig, wenn:** `docker compose up --build` die App-Shell zeigt, `/api/health` antwortet und die CI grün ist.

### M1 · Auth und Workspaces

- [x] Better Auth mit E-Mail und Passkey (WebAuthn)
- [x] OIDC über Generic OAuth, nur aktiv wenn die OIDC-Variablen gesetzt sind
- [x] Erster registrierter User wird Instanz-Admin, bei `invite` mit einmaligem Setup-Token
- [x] Registrierungsmodus `open`, `invite` oder `oidc-only`
- [x] Organization-Plugin: Rollen owner, admin, member
- [x] Persönlicher Workspace wird bei der Registrierung automatisch angelegt
- [x] Geteilte Workspaces anlegen, Einladung per Link (E-Mail kommt später)
- [x] Workspace-Umschalter in der Seitenleiste (Mockup: Inbox mit offenem Menü)
- [x] Workspace-Helper für alle Queries, Tests für die Isolation zwischen Workspaces
- [x] Einstellungen: Profil mit Zeitzone, Mitglieder, Login & OIDC

**Fertig, wenn:** zwei User sich registrieren, einen geteilten Workspace nutzen und keiner die Inhalte aus dem persönlichen Workspace des anderen sehen kann (per Test belegt).

### M2 · Projekte, Status, Issues und Board

- [x] Projekte mit Key (`ABC`) und Effort-Modus (Story Points oder T-Shirt)
- [x] Status pro Projekt mit fester Kategorie (Backlog, Todo, In Progress, Done, Cancelled), Standard-Set beim Anlegen
- [x] Issues: Key fortlaufend pro Projekt, Titel, Markdown-Body, Status, Priorität, Effort, Assignee, Labels (pro Workspace)
- [x] Relationen: blocks/blocked by, parent/sub-issue, relates to
- [x] Kommentare mit Markdown
- [x] Activity Log mit Quelle
- [x] Board nach Mockup: Drag and Drop (dnd-kit), Reihenfolge per Fractional Indexing, Spalten Done und Cancelled standardmäßig eingeklappt
- [x] Listenansicht mit Filtern (Status, Label, Priorität, Assignee)
- [x] Issue-Detail nach Mockup
- [x] Live-Updates per SSE

**Fertig, wenn:** zwei Browserfenster dasselbe Board zeigen und eine verschobene Karte im zweiten Fenster ohne Neuladen erscheint.

### M3 · Todos, Fälligkeit, Erinnerungen und Inbox

- [x] Todos als Issues ohne Projekt im Eingang des Workspaces
- [x] Todos-Screen nach Mockup: gruppiert nach überfällig, heute, diese Woche, ohne Datum; Erledigt eingeklappt; Umschalter „Eingang dieses Workspaces“ / „Alle Workspaces“
- [x] Schnelleingabe mit Datumserkennung (chrono-node plus eigene Regeln für Deutsch)
- [x] „In Projekt verschieben“ vergibt Key und ersten Status der Kategorie Todo
- [x] Fälligkeit mit optionaler Uhrzeit, Erinnerungen absolut oder relativ, Standard-Erinnerung pro User
- [x] Scheduler im Prozess: prüft jede Minute, holt Verpasstes nach einem Neustart nach
- [x] Benachrichtigungs-Tabelle, Watcher, In-App-Inbox nach Mockup mit Zähler in der Seitenleiste (SSE)
- [x] Schlummern aus der Inbox: in 1 Std., heute Abend, morgen früh

**Fertig, wenn:** ein Todo mit Erinnerung in zwei Minuten angelegt wird und die Erinnerung pünktlich in der Inbox erscheint, auch wenn der Container zwischendurch neu gestartet wurde.

### M4 · Docs

- [x] Doc-Baum mit Ordnern pro Projekt
- [x] Editor mit CodeMirror 6, Speichern mit Debounce, Anzeige „Gespeichert“
- [x] Vorschau-Modus mit bereinigtem Markdown-Rendering
- [x] Wikilinks `[[Doc]]` und `[[ABC-42]]` mit Autocomplete (Mockup Doc-Editor), Issue-Links als Chip mit Status
- [x] Link-Tabelle beim Speichern aktualisieren, Backlinks an Docs und Issues
- [x] Volltextsuche mit FTS5 über Docs, Issues und Kommentare
- [x] Command Palette (⌘K) für Suche und Navigation

**Fertig, wenn:** ein Doc ein Issue per Wikilink erwähnt, das Issue das Doc unter „Verlinkte Docs“ zeigt und beide über ⌘K findbar sind.

### M5 · Theme, Mobil und MVP-Release

- [x] Hell, Dunkel und System, gespeichert im Profil und als Cookie, ohne Aufblitzen beim Laden
- [x] Mobile Ansicht nach Mockup „Board mobil“: Status-Chips oben, Tab-Leiste unten
- [x] PWA-Manifest und Icons aus `docs/brand`
- [x] Tastenkürzel (C für neues Issue, ⌘K, Escape, Umschalt+D für den Theme-Wechsel)
- [x] Navigation und Formulare überarbeiten: Projektumschalter, Dateibaum im Docs-Bereich, Kontomenü, gegliederte Einstellungen, einheitliche Umschalter und Kalender für Fälligkeiten und Erinnerungen
- [x] Uhrzeit für Fälligkeiten, Erinnerungen und Vorgaben per Tastatur oder Popover wählen
- [x] Geteilte Workspaces direkt im Dialog anlegen
- [x] Desktop-Seitenleiste per Maus und Tastatur anpassen, auf Symbole einklappen und die Auswahl im Browser speichern
- [x] Leere Zustände und Fehlerseiten
- [x] README mit Installation per Docker Compose, Konfiguration und Backup
- [x] Release `v0.1.0` mit Changesets vorbereiten. GitHub-Release und GHCR-Image erst bei manueller Freigabe veröffentlichen

**Fertig, wenn:** eine frische Installation mit den Schritten aus dem README in unter fünf Minuten läuft.

## Phase 2 · Agents und Benachrichtigungen

### M6 · MCP, API-Keys und Discord

- [x] MCP-Server unter `/mcp` mit den Tools aus der Spec, als dünne Hülle um die Domain-Funktionen
- [x] OAuth für MCP-Clients über das MCP-Plugin von Better Auth
- [x] API-Keys mit Scopes `read` und `write`, optional pro Projekt
- [x] Einstellungen → Integrationen nach Mockup: Endpoint, Zugänge, Widerrufen
- [x] Activity Log zeigt „via MCP“ mit Client-Namen
- [x] Benachrichtigungs-Ereignisse aus der Spec vollständig, Bündeln innerhalb weniger Minuten
- [x] Discord-Webhooks pro Workspace, pro Projekt und persönlich, mit Ereignis-Filter und Testnachricht
- [x] Ausgehender generischer Webhook
- [x] Signal als Ziel über ein eigenes signal-cli-rest-api-Gateway
- [x] Benachrichtigungs-Einstellungen pro User und Kanal

**Fertig, wenn:** ein MCP-Client sich per OAuth verbindet, ein Issue verschiebt, die Änderung im Activity Log mit Quelle steht und in Discord ankommt.

## Phase 3 · Connectors

### M7 · GitHub und Azure DevOps

- [x] Connector-Interface (verbinden, abrufen, Status-Mapping, externe Referenz)
- [x] GitHub mit PAT: Issues eines Repos in ein Projekt übernehmen, Polling, optional Webhook
- [x] Feld-Ownership: Titel, Beschreibung, Status und Quell-Labels schreibgeschützt
- [x] Azure DevOps mit PAT: Work Items, Mapping je Prozessvorlage
- [x] Connector-Karten in den Einstellungen nach Mockup

**Fertig, wenn:** ein Issue, das auf GitHub geschlossen wird, nach dem nächsten Poll in Tsumiki in der Kategorie Done steht.

## Phase 4 · Ausbau

### M8 · Diagramme, Skizzen und Export

- [x] Mermaid-Codeblöcke in der Vorschau, nur bei Bedarf geladen, Theme folgt Hell/Dunkel
- [x] Excalidraw-Skizzen: anlegen, bearbeiten, einbetten per `![[name.excalidraw]]`, SVG-Vorschau
- [x] Vault-Export und -Import (Skizzen als `.excalidraw.md`)
- [x] ICS-Kalender-Feed pro User mit geheimem Token
- [x] Gespeicherte Ansichten und Filter
- [x] Graph-Ansicht für Docs
- [x] Wiederkehrende Todos

### M9 · Navigation und Arbeitsfluss

- [x] „My work“ als Startseite: zugewiesene Issues und Todos aller Workspaces in einer Liste
- [x] Seitenleiste mit allen Projekten, persönlichen Pins und einem Kontomenü
- [x] Gemeinsamer Projekt-Header mit „Issues“ und „Docs“, Ansichten als Reiter
- [x] Schnelleingabe für Issues und Todos in einer Zeile
- [x] Detailbereich neben der Liste, Eigenschaften direkt änderbar, „Undo“ nach Änderungen
- [x] ⌘K mit Aktionen, Tastenkürzel für Listen, Board und Inbox

**Fertig, wenn:** sich ein Issue von jeder Seite aus in einer Zeile anlegen, öffnen und erledigen lässt, ohne die Liste zu verlassen.

### M10 · Anmeldung und Verwaltung

- [x] Mehrere OIDC-Provider per nummerierten Env-Variablen, eine Schaltfläche pro Provider
- [x] Login-Seite zeigt nur verfügbare Methoden und nennt den Grund, wenn eine OIDC-Anmeldung scheitert
- [x] Registrierungsmodus kommt entweder aus der Env-Variable oder aus den Einstellungen
- [x] Workspaces und Projekte umbenennen
- [x] „Create workspace“ nur noch im Workspace-Menü
- [x] Profilbilder aus OIDC

**Fertig, wenn:** sich zwei User über zwei verschiedene Provider anmelden und ihr Profilbild in der App erscheint.
