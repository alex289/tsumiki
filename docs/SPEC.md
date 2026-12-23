# Tsumiki – Projekt-Spec

Stand: 21. Dezember 2026

## Vision und Zielgruppe

Tsumiki verbindet Wissens-Docs wie in Obsidian mit Issue-Tracking wie in Jira in einer Open-Source-Web-App, die man selbst hostet. Docs und Issues leben im selben Projekt und sind über Wikilinks verbunden. KI-Agents arbeiten über MCP gleichberechtigt mit.

Der Name kommt vom japanischen 積み木 (Bauklötze): Projekte entstehen aus vielen kleinen Bausteinen.

- **Zielgruppe:** kleine Teams und Einzelpersonen, die ihre Daten selbst hosten wollen
- **Betrieb:** ein Docker-Container pro Instanz mit beliebig vielen Workspaces, kein SaaS
- **Abgrenzung:** kein Ersatz für große Enterprise-Jira-Setups und keine Echtzeit-Kollaboration in v1

## Entscheidungen

Die Grundsatzfragen sind geklärt. Offene Punkte stehen am Ende der Spec.

| Thema | Entscheidung |
| --- | --- |
| Lizenz | MIT |
| Betrieb | Open Source, self-hosted, ein Container pro Instanz |
| Sprache der Oberfläche | Nur Englisch, ohne Übersetzungsschicht |
| Workspaces | Mehrere pro Instanz über das Organization-Plugin von Better Auth. Jeder User bekommt einen persönlichen Workspace. Rechte gelten pro Workspace |
| Docs und Issues | Leben im selben Projekt, verbunden über `[[Wikilinks]]` und Backlinks |
| Todos | Issues ohne Projekt, im Eingang eines Workspaces |
| Speicherort Markdown | In SQLite, mit Export und Import als Obsidian-Vault |
| Editor | Rohes Markdown (CodeMirror 6), keine Echtzeit-Kollaboration in v1 |
| Diagramme | Mermaid-Codeblöcke im Markdown |
| Skizzen | Excalidraw (MIT), gespeichert als `.excalidraw`-Datei |
| Theme | Hell, Dunkel oder System, pro User gespeichert |
| Benachrichtigungen | In-App-Inbox, Discord und Signal in v1, E-Mail später |
| Connectors | Einweg-Sync von GitHub und Azure DevOps nach Tsumiki, nie zurück |
| Status | Eigene Status pro Projekt, jeder gehört zu einer festen Kategorie. Spalten der Kategorien Done und Cancelled sind auf dem Board standardmäßig eingeklappt |
| Desktop-App | Vorerst nicht, PWA reicht. Tauri später, falls nötig |
| Agents | MCP-Server mit OAuth plus API-Keys |

## Tech-Stack

TanStack Start statt nur Router, weil MCP-Endpoint, Webhooks und Auth ohnehin einen Server brauchen. Start ist seit 13. Oktober 2026 als 1.0 stabil.

| Bereich | Wahl | Anmerkung |
| --- | --- | --- |
| Framework | TanStack Start, React, Vite | Server Functions und Server Routes für API und MCP |
| UI | shadcn/ui mit Base UI, Tailwind CSS, Geist + Geist Mono | Command Palette mit Base UI Autocomplete und Dialog |
| Auth | Better Auth | Generic OAuth/SSO für OIDC, MCP-Plugin, API-Key-Plugin |
| Datenbank | SQLite mit Drizzle | WAL-Modus, FTS5 für die Volltextsuche |
| Editor | CodeMirror 6 | Markdown-Modus, Autocomplete für `[[` |
| Echtzeit | Server-Sent Events | Board-Updates, kein WebSocket nötig |
| Tooling | oxlint, oxfmt | oxfmt ist noch Beta, Version pinnen |
| Kanban-Sortierung | Fractional Indexing | Kein Umnummerieren beim Verschieben |
| Betrieb | Ein Docker-Image, amd64 + arm64 | Läuft auch auf einem Raspberry Pi |

## Datenmodell

Ein Workspace enthält Projekte, jedes Projekt enthält Issues und Docs. Status gehören immer zu einer festen Kategorie, damit Agents, Connectors und Statistiken eigene Status verstehen.

| Entität | Wichtige Felder | Hinweis |
| --- | --- | --- |
| Workspace | Name, Slug, Typ (persönlich oder geteilt), Mitglieder mit Rolle | Organisation im Organization-Plugin |
| Projekt | Name, Key (z. B. `ABC`), Effort-Modus | Key bildet die Issue-IDs |
| Status | Name, Farbe, Kategorie, Position | Kategorie: Backlog, Todo, In Progress, Done, Cancelled |
| Issue | Key (`ABC-123`), Titel, Markdown-Body, Status, Priorität, Effort, Fälligkeit (Datum, optional Uhrzeit), Assignee, Labels, Rang | Projekt optional: ohne Projekt ist es ein Todo |
| Label | Name, Farbe | Pro Workspace, optional auf ein Projekt beschränkt |
| Priorität | Feste Skala | None, Low, Medium, High, Urgent |
| Effort | Story Points oder T-Shirt-Größe | Pro Projekt wählbar |
| Relation | Typ, Quelle, Ziel | blocks / blocked by, parent / sub-issue, relates to |
| Doc | Titel, Pfad/Ordner, Markdown-Body | Gehört zu einem Projekt |
| Link | Quelle, Ziel | Aus `[[...]]` geparst, Basis für Backlinks |
| Skizze | Excalidraw-JSON, SVG-Vorschau | Eingebettet per `![[name.excalidraw]]` |
| Kommentar | Autor, Markdown, Zeitstempel | An Issues |
| Activity | Akteur, Aktion, Vorher/Nachher, Quelle | Quelle: UI, MCP, API-Key, Connector |
| Watcher | User, Issue oder Doc | Bestimmt, wer benachrichtigt wird. Dazu kommt die Tabelle Erinnerung: User, Issue, Zeitpunkt (absolut oder relativ), gesendet am |
| Benachrichtigung | Empfänger, Ereignis, Auslöser, gelesen | Speist Inbox, Discord, Signal und Webhooks |
| Anhang | Datei, Größe, Speicherort | Volume oder S3-kompatibel |
| Externe Referenz | Connector, externe ID, URL, letzter Sync | Verknüpft gesyncte Issues |

## Docs und Markdown

Docs werden als rohes Markdown in CodeMirror 6 geschrieben und in SQLite gespeichert. Die Verbindung zu Issues läuft über Wikilinks.

- **Wikilinks:** `[[Doc-Titel]]` verlinkt ein Doc, `[[ABC-42]]` ein Issue. Beim Tippen von `[[` schlägt der Editor passende Ziele vor.
- **Backlinks:** Jedes Doc und jedes Issue zeigt, wo es erwähnt wird. Die Links werden beim Speichern geparst und in der Link-Tabelle abgelegt.
- **Vorschau:** Issue-Links rendern als Chip mit Status und Titel.
- **Suche:** FTS5 über Docs, Issues und Kommentare, erreichbar über die Command Palette.
- **Ordner:** Alle Workspace-Mitglieder dürfen Docs und Ordner anlegen, bearbeiten, umbenennen und verschieben.
- **Link-Ziele:** Doc-Titel sind pro Projekt eindeutig. Doc-Links beziehen sich auf das aktuelle Projekt, Issue-Keys auf den aktiven Workspace. Beim Umbenennen eines Docs werden passende Wikilinks in Docs, Issue-Beschreibungen und Kommentaren automatisch aktualisiert.
- **Vault-Export und -Import:** Alle Mitglieder können Docs, Ordner und Skizzen eines Projekts als Obsidian-kompatibles ZIP exportieren und importieren. Bestehende Ordner werden wiederverwendet. Bei Konflikten mit Dateipfaden oder Titeln wird der Import vor der ersten Änderung abgebrochen.
- **Graph-Ansicht:** Alle Docs des aktuellen Projekts, auch ohne Verbindungen. Kanten zeigen Wikilinks zwischen diesen Docs.
- **Später:** Daily Notes, Vorlagen für Docs und Issues.

## Auth und Rollen

Better Auth übernimmt Login, Sessions und Rollen. OIDC ist optional, damit niemand ohne eigenen Identity Provider ausgesperrt wird.

- **Login-Methoden:** E-Mail und Passkey (WebAuthn mit Benutzerverifizierung), OIDC über das Generic-OAuth-Plugin (z. B. Keycloak, Authentik, Pocket ID) mit beliebig vielen Providern, konfiguriert per nummerierten Env-Variablen (`TSUMIKI_OIDC_<n>_NAME`, `_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET`)
- **Login-Seite:** Sie zeigt nur nutzbare Methoden: eine Schaltfläche pro OIDC-Provider und den Passkey-Login nur, wenn es in der Instanz Passkeys gibt oder sich gerade jemand damit registrieren kann.
- **Konten:** Ein Konto gehört zu der Methode, mit der es angelegt wurde. Dieselbe E-Mail-Adresse bei einem anderen Provider öffnet es nicht.
- **Profilbild:** Liefert der OIDC-Provider ein Bild, zeigt Tsumiki es statt der Initialen. Jede Anmeldung aktualisiert es. Der Browser lädt es direkt beim Provider.
- **Erster Start:** Der erste registrierte User wird Admin der Instanz. Im Modus `invite` muss der erste Admin das einmalige Setup-Token aus `TSUMIKI_SETUP_TOKEN` angeben. Nach der ersten Registrierung gilt nur noch eine Einladung.
- **Registrierungsmodus:** offen, nur mit Einladung oder nur über OIDC. Ist `TSUMIKI_REGISTRATION` gesetzt, gilt dieser Wert und die Einstellungen zeigen ihn nur an. Ohne Env-Variable wählt der Instanz-Admin den Modus in den Einstellungen, Standard ist `invite`.
- **Rollen:** Owner, Admin und Mitglied pro Workspace über das Organization-Plugin. Eigene Rollen sind per Access Control möglich.
- **Mitglieder entfernen:** Owner entfernen Admins und Mitglieder, Admins nur Mitglieder. Owner können nicht entfernt werden. Der Zugriff samt API-Keys, Agent-Verbindungen und Erinnerungen im Workspace endet sofort, offene Einladungen dieser Person verfallen. Issues, Docs, Kommentare und Zuweisungen bleiben erhalten. Eingerichtete Connectoren gehen an die Person über, die das Mitglied entfernt.
- **Einladungen zurückziehen:** Owner und Admins sehen offene Einladungen und können sie zurückziehen. Der Link ist danach ungültig.
- **Projektverwaltung:** Owner und Admin verwalten Projekte und Status und benennen Projekte um. Der Projekt-Key bleibt dabei gleich. Alle Mitglieder können Issues, Labels, Relationen und Kommentare bearbeiten.
- **Gespeicherte Ansichten:** Mitglieder speichern pro Projekt persönliche Filter samt Board- oder Listenansicht. Owner und Admin verwalten zusätzlich gemeinsame Ansichten für alle Mitglieder.
- **Angepinnt:** Jedes Mitglied pinnt gespeicherte Ansichten und Docs in seine Seitenleiste. Pins sind persönlich und gelten pro Workspace.
- **Standardstatus:** Backlog, Todo, In Progress, Review (Kategorie In Progress), Done und Cancelled.
- **Agent-Zugänge:** OAuth-Tokens für MCP-Clients und API-Keys, beide an einen User gebunden
- **Zugriff:** Mitglieder verwalten eigene Zugänge. Jeder Zugang gilt für einen Workspace und optional für ein Projekt. OAuth unterstützt Client-Metadaten-URLs und dynamische Registrierung mit ausdrücklicher Zustimmung.

## Workspaces und Teilen

Alles in Tsumiki gehört zu einem Workspace. Ein Workspace ist eine Organisation im Organization-Plugin von Better Auth, das Mitglieder, Einladungen und Rollen mitbringt. Rechte gelten pro Workspace, private Projekte oder Teams innerhalb eines Workspaces sind nicht vorgesehen. Das ist kein SaaS-Multi-Tenant, sondern mehrere Workspaces in einer Instanz und einer SQLite-Datei.

- **Persönlicher Workspace:** wird bei der Registrierung automatisch angelegt (Hook beim Erstellen des Users). Nur der User selbst sieht ihn.
- **Geteilte Workspaces:** für Teams oder gemeinsame Projekte. Teilen heißt: Leute per Einladungslink oder E-Mail in den Workspace holen.
- **Umbenennen:** Owner und Admins benennen Workspaces um, auch den persönlichen.
- **Projekt verschieben:** Ein Projekt lässt sich vom persönlichen in einen geteilten Workspace verschieben, wenn es später doch gemeinsam bearbeitet wird.
- **Workspace-Wechsel:** Umschalter oben in der Seitenleiste. Die aktive Auswahl speichert Better Auth in der Session.
- **Übergreifende Sicht:** „My work“ und die Inbox zeigen Einträge aus allen Workspaces des Users. Bearbeiten lassen sich nur Einträge des aktiven Workspaces. Wer einen anderen Eintrag öffnet, wechselt dabei in dessen Workspace.
- **Daten:** Jede Tabelle mit Inhalt bekommt eine `workspaceId`. Jede Query und jedes MCP-Tool filtert danach.

## Todos ohne Projekt

Ein Todo ist ein Issue ohne Projekt. So bleibt es ein einziges Datenmodell, und ein Todo kann später ohne Umbau in ein Projekt wandern.

- Todos landen im **Eingang** des Workspaces: privat im persönlichen, gemeinsam im geteilten.
- Die Woche endet am Sonntag. Spätere Fälligkeiten stehen unter „Later“.
- Sie haben nur offen/erledigt, Fälligkeit, Labels und Assignee. Priorität und Effort sind optional.
- **In Projekt verschieben** vergibt einen Issue-Key und den ersten Status der Kategorie Todo.
- Schnell anlegen per Tastenkürzel von überall, auch über MCP (`create_issue` ohne Projekt).
- In einem geteilten Workspace gehört ein neues Todo aus der Schnelleingabe der Person, die es anlegt. Sie kann es vor dem Speichern jemand anderem zuweisen oder offen lassen.

## My work und Schnelleingabe

„My work“ ist die Startseite. Sie sammelt offene Issues, die dem User zugewiesen sind, und alle Todos aus seinen Workspaces in einer Liste.

- **Gruppen:** Overdue, Today, In progress, This week, Later, No date und Unassigned todos. „Assigned to others“ und „Completed“ enthalten nur Todos und sind eingeklappt. „In progress“ enthält begonnene Issues ohne Fälligkeit.
- **Zähler:** Die Seitenleiste zeigt, wie viele eigene Einträge heute fällig oder überfällig sind.
- **Schnelleingabe (C):** Eine Zeile legt Issues und Todos an, zum Beispiel `Fix login #web @sam !high tomorrow 9am`. Mit Projekt entsteht ein Issue, ohne Projekt ein Todo. Auf einer Projektseite ist das Projekt vorausgewählt. Unbekannte Angaben bleiben im Titel. Ein Issue beginnt im ersten Status der Kategorie Todo.
- **Detailbereich:** Issues und Todos öffnen sich neben der Liste. Titel, Status, Priorität, Zuweisung und Fälligkeit lassen sich dort direkt ändern. Für Issues gibt es weiterhin die ganze Seite.
- **Rückgängig:** Nach einer Änderung an Status, Priorität, Zuweisung oder Fälligkeit und nach dem Abhaken lässt sich der letzte Schritt kurz zurücknehmen. Ausgenommen ist das Abhaken wiederkehrender Todos, weil dabei schon der nächste Termin entsteht.
- **⌘K:** durchsucht Inhalte, öffnet Seiten und führt Aktionen für den ausgewählten Eintrag aus.
- **Inbox:** zeigt zuerst Ungelesenes. „Needs you“ enthält Zuweisungen, Erwähnungen, Erinnerungen, überfällige Einträge und Einladungen. Alles andere steht unter „Updates“.

## Fälligkeit und Erinnerungen

Issues und Todos haben eine Fälligkeit mit optionaler Uhrzeit und beliebig viele Erinnerungen. Die Fälligkeit ist die Deadline, eine Erinnerung ist der Zeitpunkt, an dem Tsumiki benachrichtigt.

- **Fälligkeit:** Datum, optional mit Uhrzeit. Ohne Uhrzeit gilt der ganze Tag.
- **Erinnerungen:** absolut (z. B. Do, 9:00) oder relativ zur Fälligkeit (z. B. 1 Std. vorher, am Vortag 18:00). Eine Erinnerung gehört dem User, der sie setzt. Standard-Erinnerungen sind zunächst deaktiviert. Jeder User kann sie selbst aktivieren, z. B. 30 Min. vorher bei Uhrzeit und 9:00 am Tag ohne Uhrzeit.
- **Zustellung:** Inbox und persönliche Ziele (Discord, Signal, Webhook) in v1, Web-Push und E-Mail später.
- **Schlummern:** direkt aus der Benachrichtigung: in 1 Std., heute Abend (20:00, nur davor verfügbar), morgen früh (08:00), jeweils in der Profil-Zeitzone.
- **Zeitzonen:** gespeichert wird in UTC, die Zeitzone steht im User-Profil. Anzeige und relative Angaben richten sich danach.
- **Technik:** kein externer Dienst. Ein Scheduler im Container prüft jede Minute die Tabelle `reminder` auf fällige Einträge. Nach einem Neustart holt er verpasste Erinnerungen nach.
- **Schnelleingabe:** „morgen 9 Uhr“ oder „Fr 18:00“ im Titel wird als Fälligkeit erkannt. chrono-node kann das, unterstützt Deutsch aber nur teilweise. Für häufige deutsche Ausdrücke braucht es eigene Regeln.
- **MCP:** `create_issue` und `update_issue` nehmen Fälligkeit und Erinnerungen an. Ein Agent kann so „erinnere mich morgen daran“ umsetzen.
- **Kalender-Feed:** Persönlicher ICS-Link für alle offenen Issues und Todos mit Fälligkeit in allen aktuellen Workspaces des Users. Der geheime Link lässt sich ersetzen oder widerrufen.
- **Wiederkehrende Todos:** täglich, wöchentlich oder monatlich. Beim Abhaken entsteht einmalig der nächste Termin im ursprünglichen Rhythmus. Verpasste Termine werden übersprungen. Die lokale Uhrzeit bleibt erhalten. In kurzen Monaten gilt bei Bedarf der letzte Tag, danach wieder der ursprüngliche Kalendertag. Nur relative Erinnerungen werden übernommen.

## Benachrichtigungen

Jedes Ereignis erzeugt einen Eintrag für die Watcher eines Issues oder Docs. Jeder User legt pro Kanal fest, was er bekommt.

| Ereignis | Wer wird benachrichtigt |
| --- | --- |
| Zugewiesen | Neuer Assignee |
| @-Erwähnung in Issue, Kommentar oder Doc | Erwähnte Person |
| Neuer Kommentar | Watcher |
| Statuswechsel | Watcher |
| Eigene Erinnerung erreicht, Fälligkeit überschritten | Wer die Erinnerung gesetzt hat bzw. der Assignee |
| Änderung durch einen Agent über MCP | Assignee und Ersteller |
| Einladung in einen Workspace | Eingeladene Person |

- **Watcher automatisch:** Ersteller, Assignee, Kommentierende und Erwähnte
- **Kanäle:** In-App-Inbox mit SSE und Badge, Discord, Signal und ein ausgehender Webhook für eigene Systeme wie ntfy oder Gotify (v1). E-Mail per SMTP und Web-Push über die PWA kommen später.
- **Bündeln:** Mehrere Änderungen am selben Issue innerhalb von drei Minuten werden zu einer Benachrichtigung zusammengefasst.
- **Vorgaben:** Inbox aktiv, externe Kanäle erst nach Einrichtung. Erinnerungen werden sofort zugestellt.
- **Ziele:** Owner und Admins verwalten gemeinsame Ziele, Mitglieder ihre persönlichen. Standardmäßig nur öffentliches HTTPS, selbst gehostete Dienste nur über eine explizite Host-Freigabe.

**Discord:** Ein Ziel ist eine Webhook-URL eines Discord-Kanals, ein Bot ist nicht nötig. Ziele lassen sich pro Workspace oder pro Projekt anlegen, jeweils mit eigenem Filter (z. B. neue Issues, erledigt, Kommentare, Änderungen durch Agents). Nachrichten kommen als Embed mit Key, Titel, Status-Farbe und Link. Wer persönliche Benachrichtigungen in Discord will, hinterlegt eine eigene Webhook-URL, etwa für einen privaten Server. Die URLs werden wie Connector-Tokens verschlüsselt gespeichert.

**Signal:** Signal hat keine offizielle HTTP-API. Tsumiki sendet deshalb über ein selbst betriebenes Gateway mit [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api) (`POST /v2/send`). Jedes Ziel enthält Gateway-URL, Absendernummer und einen Empfänger (Telefonnummer im internationalen Format oder Gruppen-ID `group.…`), alles zusammen verschlüsselt gespeichert. Scopes, Ereignis-Filter und Testnachricht funktionieren wie bei Discord. Nachrichten sind reiner Text mit Titel, Änderungen und Link. Für Gateways im privaten Netz oder über HTTP gilt dieselbe Host-Freigabe wie bei Webhooks. Das Gateway hat keine eigene Anmeldung und darf nicht ungeschützt öffentlich erreichbar sein.

## Diagramme und Skizzen

Diagramme sind Text, Skizzen sind Dateien. Beides bleibt mit Obsidian kompatibel.

- **Diagramme:** Mermaid-Codeblöcke im Markdown, im Vorschau-Modus gerendert. Obsidian kann das ebenfalls, und Agents können Diagramme über MCP einfach als Text schreiben. Mermaid wird erst geladen, wenn ein Doc einen solchen Block enthält.
- **Skizzen:** Excalidraw als React-Komponente (MIT-Lizenz). Gespeichert als `.excalidraw`-JSON plus SVG-Vorschau, eingebettet per `![[skizze.excalidraw]]`. Öffnen per Klick, Bearbeiten im Vollbild.
- **Vault-Export:** Skizzen als `.excalidraw.md` exportieren, dem Format des Obsidian-Excalidraw-Plugins.
- **Nicht tldraw:** Das tldraw-SDK braucht in Produktion einen Lizenzschlüssel, die kostenlose Hobby-Lizenz gilt nur für nicht-kommerzielle Nutzung. Für ein Open-Source-Tool, das andere auch kommerziell betreiben, passt das nicht.

## Hell und Dunkel

Tsumiki hat ein helles und ein dunkles Theme, Standard ist die Systemeinstellung.

- Umsetzung über die CSS-Variablen von shadcn/ui und die Klasse `dark` am `html`-Element
- Die Wahl liegt im User-Profil und zusätzlich in einem Cookie, damit das SSR gleich das richtige Theme ausliefert und nichts aufblitzt.
- Mermaid, Excalidraw und CodeMirror wechseln ihr Theme mit.

## MCP für Agents

Tsumiki stellt einen MCP-Server unter `/mcp` bereit. Agents handeln immer im Namen eines Users und jede Änderung landet im Activity Log.

- **OAuth:** Das MCP-Plugin von Better Auth macht Tsumiki zum OAuth-2.1-Server für MCP-Clients. In der aktuellen Version braucht es zusätzlich das JWT-Plugin.
- **API-Keys:** Für CI, Skripte und Clients ohne OAuth-Flow, pro User erstellt und widerrufbar
- **Scopes:** `read` und `write`, optional pro Projekt eingeschränkt
- **Nachvollziehbarkeit:** Activity-Einträge zeigen „via MCP“ mit Client-Namen, z. B. „Alex via Claude“

| Tool | Zweck | Scope |
| --- | --- | --- |
| `list_projects` | Projekte und ihre Status auflisten | read |
| `search` | Volltextsuche über Docs und Issues | read |
| `list_issues` | Issues nach Status, Label, Priorität, Assignee filtern | read |
| `get_issue` | Issue mit Kommentaren, Relationen und verlinkten Docs | read |
| `create_issue` | Neues Issue anlegen | write |
| `update_issue` | Felder ändern, Status verschieben | write |
| `add_comment` | Kommentar an ein Issue | write |
| `get_doc` | Doc mit Backlinks lesen | read |
| `create_doc` / `update_doc` | Docs schreiben | write |

## Connectors: GitHub und Azure DevOps

Der Sync läuft nur von GitHub und Azure DevOps nach Tsumiki. Felder aus der Quelle sind in Tsumiki schreibgeschützt, damit der nächste Sync keine lokalen Änderungen überschreibt.

| Feld | Gehört | In Tsumiki bearbeitbar |
| --- | --- | --- |
| Titel, Beschreibung | Quelle | Nein |
| Offen/geschlossen bzw. DevOps-State | Quelle, gemappt auf Status-Kategorie | Nein |
| Labels/Tags aus der Quelle | Quelle | Nein |
| Zuweisung und Fälligkeit | Quelle, wenn vorhanden | Nur ohne Quellwert |
| Priorität, Effort | Tsumiki | Ja |
| Tsumiki-Labels, Verlinkungen zu Docs, Kommentare | Tsumiki | Ja |

- **Status-Mapping:** GitHub kennt nur offen und geschlossen. Azure DevOps hat je nach Prozessvorlage (Agile, Scrum, CMMI) eigene States, daher eine Mapping-Tabelle pro Connector.
- **Aktualisierung:** Polling als Standard (Intervall konfigurierbar), Webhooks optional für öffentlich erreichbare Instanzen
- **Auth:** Personal Access Token für beide in v1, verschlüsselt gespeichert. Eine GitHub App kann später folgen.
- **Verwaltung:** Owner und Admins verwalten Connectors für GitHub.com und Azure DevOps Services. Standardintervall sind fünf Minuten.
- **Import:** Neue Issues und Work Items werden nur im offenen Zustand übernommen. Bereits übernommene Einträge folgen auch beim Schließen der Quelle. GitHub ordnet `open` standardmäßig Todo und `closed` Done zu.
- **Unterbrechungen:** Beim Trennen oder Wegfall eines Eintrags bleiben das Issue und lokale Änderungen erhalten. Der Eintrag wird als nicht mehr synchronisiert gekennzeichnet. Bei erneuter Verbindung erfolgt der Abgleich über die externe ID.
- **Zuweisung:** Owner und Admins können pro Connector GitHub-Logins und Azure-Identitäten Mitgliedern zuordnen. Manuelle Zuordnungen haben Vorrang vor exakter E-Mail-Übereinstimmung. Das erste zuordenbare Mitglied wird ausgewählt, weitere und unbekannte Namen bleiben sichtbar.
- **Fälligkeit:** GitHub-Milestone bzw. Azure-Work-Item. Sobald die Quelle Zuweisung oder Fälligkeit entfernt, gilt der zuvor gespeicherte lokale Wert wieder.
- **Zuordnung:** Ein Connector bindet ein Repo bzw. ein DevOps-Projekt an ein Tsumiki-Projekt.
- **Erweiterbar:** Connectors über ein gemeinsames Interface, damit GitLab oder Gitea später dazukommen können

## Deployment und Self-Hosting

Tsumiki läuft als ein Container mit einem Volume unter `/data`. Mehr braucht eine Instanz nicht.

```yaml
services:
  tsumiki:
    image: ghcr.io/<org>/tsumiki:latest
    ports:
      - "3000:3000"
    volumes:
      - ./data:/data
    environment:
      TSUMIKI_URL: https://tsumiki.example.com
      TSUMIKI_SECRET: <zufälliger String>
      TSUMIKI_REGISTRATION: invite
```

- **Daten:** SQLite-Datei und Anhänge unter `/data`, WAL-Modus aktiv
- **Migrationen:** Drizzle-Migrationen laufen automatisch beim Start
- **Konfiguration:** alles über Env-Variablen mit sinnvollen Defaults, dazu eine `.env.example`
- **Secrets:** Connector-Tokens werden mit einem Schlüssel aus `TSUMIKI_SECRET` verschlüsselt
- **Backups:** Litestream oder ein einfacher `sqlite3 .backup`-Job, im README dokumentiert
- **Image:** Multi-Arch (amd64, arm64), Healthcheck unter `/api/health`
- **Telemetrie:** keine

## Roadmap

| Phase | Inhalt |
| --- | --- |
| 1 · Kern (MVP) | Auth (E-Mail mit Passkey, optional OIDC), Workspaces und Teilen, Projekte, Issues, Todos, Kanban mit eigenen Status, Docs mit Wikilinks, Backlinks, Suche, Hell und Dunkel |
| 2 · Agents & Inbox | MCP-Server, OAuth + API-Keys, Scopes read/write, Activity Log, Benachrichtigungen (Inbox, Discord, Erinnerungen) |
| 3 · Connectors | GitHub-Sync, Azure-DevOps-Sync, Status-Mapping, Polling + Webhooks |
| 4 · Ausbau | Mermaid-Diagramme, Excalidraw-Skizzen, Command Palette, gespeicherte Views, Graph-Ansicht, Vault-Export |

Phase 1 reicht für den eigenen Alltag. Die Agents kommen vor den Connectors, weil MCP der eigentliche Unterschied zu anderen Tools ist.

## Offene Fragen

- [ ] Anhänge: Nur lokales Volume in v1, oder direkt S3-kompatiblen Speicher anbieten?
- [ ] Domain und GitHub-Organisation für Tsumiki sichern

## Quellen

- [TanStack Start 1.0 is Stable](https://tanstack.com/blog/tanstack-start-1-0)
- [Better Auth: MCP-Plugin](https://better-auth.com/docs/plugins/mcp)
- [Better Auth: Organization-Plugin](https://better-auth.com/docs/plugins/organization)
- [Oxfmt Beta](https://oxc.rs/blog/2026-02-24-oxfmt-beta)
- [tldraw: License key](https://tldraw.dev/sdk-features/license-key)
- [Excalidraw: JSON-Schema](https://docs.excalidraw.com/docs/codebase/json-schema)
