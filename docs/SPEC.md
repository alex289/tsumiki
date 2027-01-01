# Tsumiki spec

Product decisions and the reasons behind them. Setup and configuration are in the [README](../README.md), the stack and code rules in [AGENTS.md](../AGENTS.md), the interface in [DESIGN.md](DESIGN.md).

When a decision changes, update this file in the same commit.

## Vision

Tsumiki combines knowledge docs like Obsidian with issue tracking like Jira in one open-source web app that people host themselves. Docs and issues live in the same project and are connected through wikilinks. AI agents work alongside people over MCP.

The name comes from the Japanese 積み木 (building blocks): projects are built from many small pieces.

- **Audience:** small teams and individuals who want to host their own data
- **Operation:** one Docker container per instance with any number of workspaces, no SaaS, no telemetry
- **Not a goal:** replacing large enterprise Jira setups, or real-time collaborative editing in v1

## Decisions

| Topic | Decision |
| --- | --- |
| License | MIT |
| UI language | English only, no translation layer |
| Workspaces | Many per instance. Every user gets a personal one. Permissions apply per workspace |
| Docs and issues | Live in the same project, connected by `[[wikilinks]]` and backlinks |
| Todos | Issues without a project |
| Markdown storage | In SQLite, with export and import as an Obsidian vault |
| Editor | Raw Markdown, no real-time collaboration in v1 |
| Diagrams | Mermaid code blocks in Markdown |
| Sketches | Excalidraw, stored as `.excalidraw` JSON |
| Theme | Light, dark or system, stored per user |
| Notifications | In-app inbox, Web Push (browser & PWA), Discord, Signal and generic webhooks |
| Connectors | One-way sync from GitHub and Azure DevOps into Tsumiki, never back |
| Status | Custom statuses per project, each in a fixed category |
| Desktop app | Not for now, the PWA is enough |
| Agents | MCP server with OAuth, plus API keys |

## Data model

A workspace contains projects, and each project contains issues and docs. The full schema is in `src/server/db/schema.ts`. These rules are not obvious from it:

- **Status categories** are fixed: Backlog, Todo, In Progress, Done, Cancelled. They let agents and connectors understand custom statuses. New projects start with Backlog, Todo, In Progress, Review (category In Progress), Done and Cancelled.
- **Board:** columns in the Done and Cancelled categories are collapsed by default. Fractional indexing keeps the order, so moving a card does not renumber the others.
- **Issue keys** (`ABC-123`) are built from the project key and count up per project.
- **Priority** is a fixed scale: None, Low, Medium, High, Urgent.
- **Effort** is story points or T-shirt sizes, chosen per project.
- **Relations:** blocks / blocked by, parent / sub-issue, relates to.
- **Activity** records the actor, the action, the values before and after, and the source: UI, MCP, API key or connector.

## Docs and Markdown

- **Wikilinks:** `[[Doc title]]` links a doc, `[[ABC-42]]` an issue. In the editor, Ctrl or ⌘ and a click opens the target, an issue next to the text.
- **Suggestions:** In docs, issue descriptions and comments, typing `[[` suggests docs and issues, `@` members and `#` issues. Choosing an issue after `#` writes the same `[[ABC-42]]` link. A member is written as `@Name`, or with the email address if several members share the name. A lone `#` at the start of a line suggests nothing, because it usually begins a heading. Code has no suggestions.
- **Link targets:** Doc titles are unique per project. Doc links refer to the current project, issue keys to the active workspace. Renaming a doc updates matching wikilinks in docs, issue descriptions and comments.
- **Backlinks:** Every doc and issue shows where it is mentioned. Links are parsed on save and stored in the link table.
- **Preview:** Issue links render as a chip with status and title. Wide pages show the editor and the preview side by side, and the preview follows the editor while scrolling. "Edit" and "Preview" show one of them. The browser remembers whether someone prefers the editor alone.
- **Search:** Full-text search covers docs, issues and comments and is available from the command palette.
- **Folders:** All workspace members may create, edit, rename and move docs and folders.
- **Images:** All members can paste, drop or choose images in docs, issue descriptions and comments. They are embedded as `![[name.png]]`, optionally with a width as in `![[name.png|300]]`. Names are unique per project, so an upload with a taken name gets a number. Images from other websites are not shown, because loading them reveals who is reading.
- **Vault export and import:** All members can export and import a project's docs, folders, sketches and images as an Obsidian-compatible ZIP. Existing folders are reused. If file paths or titles conflict, the import stops before changing anything. Images that are too large or cannot be read, and images and folders with unsupported names, are skipped and listed. A ZIP can hold up to 100 MB.
- **Graph:** Shows all docs of the current project, including unconnected ones. Edges are wikilinks between these docs.

## Auth and roles

OIDC is optional, so nobody without their own identity provider is locked out.

- **Login methods:** email and passkey (WebAuthn with user verification), or OIDC (for example Keycloak, Authentik, Pocket ID). Any number of OIDC providers can be set up with numbered environment variables (`TSUMIKI_OIDC_<n>_…`).
- **Passkey sign-in:** asks for no email. The browser offers the passkeys saved for the instance, and the chosen one decides the account.
- **Login page:** shows only usable methods: one button per OIDC provider, and the passkey login only if the instance has passkeys or the visitor can register with one. If there is more than one, "Last used" marks the method of the last successful sign-in in this browser. It is remembered for 30 days in a cookie, not in the account.
- **Accounts:** An account belongs to the method it was created with. The same email address at another provider does not open it.
- **Profile image:** If the OIDC provider supplies an image, it replaces the initials. Every sign-in refreshes it. The browser loads it directly from the provider.
- **First start:** The first registered user becomes instance admin. In `invite` mode the first admin must enter the one-time token from `TSUMIKI_SETUP_TOKEN`. After that, only invitations work.
- **Registration mode:** open, invite only or OIDC only. If `TSUMIKI_REGISTRATION` is set, it applies and the settings only display it. Without it, the instance admin chooses the mode in the settings, starting with invite only. OIDC only blocks new passkey accounts, while existing ones can still sign in. The settings show email and passkey as disabled if no such account exists.
- **Roles:** owner, admin and member per workspace.
- **Project management:** Owners and admins manage projects and statuses and rename projects. The project key stays the same. All members can edit issues, labels, relations and comments.
- **Removing members:** Owners remove admins and members, admins remove only members. Owners cannot be removed. Access ends immediately, including API keys, agent connections and reminders in the workspace (a key or connection that covers other workspaces keeps working there), and the person's open invitations expire. Issues, docs, comments and assignments stay. Connectors they set up pass to whoever removes them.
- **Revoking invitations:** Owners and admins see open invitations and can revoke them. The link then stops working.
- **Saved views:** Members save personal filters with a board or list layout per project. Owners and admins also manage shared views for all members.
- **Pins:** Every member pins saved views and docs to their own sidebar. Pins are personal and apply per workspace.
- **Agent access:** Members manage their own OAuth connections and API keys. Each applies to one or more workspaces the member chooses. With a single workspace it can be limited to one project. Members can add and remove workspaces later without reconnecting the client, but only in the UI, never through the agent. New workspaces are not included automatically. OAuth supports client metadata URLs and dynamic registration with explicit consent.

## Workspaces and sharing

Everything belongs to a workspace. Permissions apply per workspace, and private projects or teams inside a workspace are not planned. This is not SaaS multi-tenancy but several workspaces in one instance and one SQLite file.

- **Personal workspace:** created automatically on registration and visible only to that user. Without an uploaded icon, it shows the user's profile image or a person icon. Shared workspaces show the first two letters of their name.
- **Shared workspaces:** for teams or joint projects. Sharing means inviting people into the workspace by link.
- **Renaming:** Owners and admins can rename workspaces, including the personal one.
- **Icons:** Owners and admins can upload an icon for a workspace and for each project, and remove it again. The browser crops it to a square of at most 256 px. SVG files work too: the browser turns them into a WebP or PNG image, so the server never stores the SVG. Without one, projects show the first letter of their key.
- **Moving projects:** A project can move from a personal to a shared workspace.
- **Across workspaces:** My work and the inbox show entries from all of the user's workspaces. Only entries of the active workspace can be edited. Opening another entry switches to its workspace.
- **Statistics:** Each workspace has a `/stats` overview reachable from the workspace menu, the command palette and `G S`. It summarizes open and completed issues, median cycle time (from the first move into an In Progress status to Done, or creation if skipped), overdue work, issue flow (rate and cumulative), status categories, priority and story points, activity by source (UI, MCP / API key, connectors), docs and wikilinks, workspace todos, storage usage and a per-project breakdown. Metrics can be filtered to one project and over 14, 30 or 90 days in the user's time zone.

## Todos

A todo is an issue without a project. This keeps a single data model, and a todo can move into a project later.

- Todos are private in a personal workspace and visible to everyone in a shared one.
- They only have open/done, a due date, labels and an assignee. Priority and effort are optional.
- Moving a todo to a project assigns an issue key and the first status in the Todo category.
- In a shared workspace, a new todo from quick entry belongs to the person who creates it. They can assign it to someone else or leave it unassigned before saving.
- **Recurring todos:** daily, weekly or monthly. Completing one creates the next occurrence once, in the original rhythm. Missed occurrences are skipped. The local time is kept. Short months use their last day if needed, then return to the original day. Only relative reminders carry over.

## My work and quick entry

My work is the start page. It lists open issues assigned to the user and all todos from their workspaces.

- **Groups:** Overdue, Today, In progress, This week, Later, No date and Unassigned todos. "Snoozed", "Assigned to others" and "Completed" are collapsed. "Assigned to others" and "Completed" contain only todos; "Snoozed" contains snoozed issues and todos, ordered by wake-up time with indefinite snoozes last. "In progress" contains started issues without a due date. The week ends on Sunday.
- **Header:** shows today's date in the user's time zone and the number of entries that are open, overdue, due today and due this week. "Open" counts every group except "Snoozed", "Assigned to others" and "Completed".
- **Counter:** The sidebar shows how many of the user's own non-snoozed entries are due today or overdue.
- **Quick entry:** One line creates issues and todos, for example `Fix login #web @sam !high tomorrow 9am`. With a project it becomes an issue, without one a todo. On a project page that project is preselected. Anything not recognised stays in the title. An issue starts in the first status of the Todo category. Dates work in English and German.
- **Side panel:** Issues and todos open next to the list, where every field can be changed in place. There is no separate edit dialog. Issues also have a full page that works the same way. Checkboxes in non-synced issue descriptions can be toggled directly while reading. An unsaved description or comment is kept while the app stays open, so opening another issue or the full page does not lose it.
- **Keeping the place:** The next and previous item (J and K, or the buttons in the panel) are those from before a change, even if the change moved the item to another group or out of the list. Closing the panel keeps the scroll position.
- **Undo:** After changing any field except the title and description, and after completing an entry, the last step can be undone for a short time. Completing a recurring todo is excluded because it has already created the next occurrence. An undo also restores the position in the status. It changes nothing if someone else has changed the same field since.
- **Several items at once:** In My work and in the list of a project, several issues and todos can be selected and changed together: status, assignee, priority, due date, snooze, labels, done, and for todos the move to a project. A selection ends when the page is left. The change is saved for all of them or for none, is one step to undo, and is recorded in the activity of each item. Fields managed by a source are left out. Status and labels need items of one project. Labels that only some of the items have stay as they are until they are clicked, and labels that someone else sets in the meantime are kept. Rows hidden by a filter are never changed. Moving todos to a project cannot be undone.
- **Command palette:** searches content, opens pages and runs actions on the selected entries. Pressing Enter before the results arrive opens the first result and never creates an entry.
- **Switching projects:** Another project opens the way the last one was left: its docs, or its issues as board or list. The browser remembers board or list, and the full page of an issue does not change it. "Assigned to me" and "Unassigned" stay selected, saved views do not, because they belong to one project.

## Due dates and reminders

The due date is the deadline. A reminder is the moment Tsumiki notifies someone.

- **Due date:** a date, optionally with a time. Without a time the whole day counts.
- **Reminders:** any number, absolute (Thu, 9:00) or relative to the due date (1 hour before, 18:00 the day before). A reminder belongs to the user who sets it. Default reminders are off until a user turns them on.
- **Snoozing issues and todos:** Open issues and todos can be snoozed until a date and time (in 1 hour, this evening at 20:00 if still ahead, tomorrow morning at 08:00, next Monday at 08:00, or a custom date and time in the profile time zone) or indefinitely. Snoozing is shared on the item, recorded in activity, editable on synced issues, and supports undo, bulk selection and MCP. Closing an issue or completing a todo clears its snooze. Snoozed items move into a collapsed "Snoozed" group in My work, are hidden by default on project boards and lists (accessible via the "Snoozed" tab or Snoozed filter), and are excluded from overdue counts, sidebar badges, reminder delivery and overdue alerts while snoozed. When a timed snooze expires, the scheduler clears it, returns the item to active views and notifies the assignee and whoever snoozed it.
- **Notification snooze:** from an inbox reminder, overdue or wake-up notification: in 1 hour, this evening (20:00, only offered before then) or tomorrow morning (08:00), in the profile time zone.
- **Time zones:** Times are stored in UTC. Display and relative times follow the time zone in the user's profile.
- **Scheduler:** runs inside the container and checks every minute, with no external service. After a restart it catches up on missed reminders.
- **Calendar feed:** a personal ICS link with all open issues and todos that have a due date, across the user's current workspaces. The secret link can be replaced or revoked.

## Notifications

Each user chooses what they receive per channel.

| Event | Who is notified |
| --- | --- |
| Assigned | New assignee |
| @-mention in an issue, comment or doc | Mentioned person |
| New comment | Watchers |
| Status change | Watchers |
| Own reminder reached, due date passed | Whoever set the reminder, or the assignee |
| Timed snooze ended | Assignee and whoever snoozed it |
| Change by an agent over MCP | Assignee and creator |
| Workspace invitation | Invited person |

- **Automatic watchers:** creator, assignee, commenters and mentioned people.
- **Inbox:** Unread entries come first. "Needs you" contains assignments, mentions, reminders, overdue entries, snooze wake-ups and invitations. Everything else is under "Updates".
- **Browser & Web Push:** Push notifications delivered via Web Push (RFC 8291/8292) and a service worker so alerts arrive even when Tsumiki is closed, including on Android and installed iOS Home Screen PWAs. VAPID keys are generated automatically per instance and stored encrypted at rest alongside encrypted push subscriptions (up to 15 devices per user). Subscriptions continue across idle sessions until explicit sign-out (or browser revocation / 410), and automatically re-register for the same opted-in account on subscription rotation; signing in as another account on a shared browser clears any leftover subscription for the previous account. Browsers without Push API support fall back to open-tab notifications via SSE. Notifications are enabled per device and filtered by the user's event preferences. The service worker never caches authenticated API responses or user content.
- **Bundling:** Several changes to the same issue within three minutes become one notification in the inbox and for external webhook destinations. Reminders, overdue alerts, snooze wake-ups and Web Push alerts are delivered immediately; push alerts for the same issue collapse under one notification tag while reminders, overdue alerts and snooze wake-ups stay separate.
- **Defaults:** The inbox is on, external channels only after setup.
- **Destinations:** Owners and admins manage shared destinations, members their personal ones. Only public HTTPS is allowed by default. Self-hosted services need an explicit host allowance (`TSUMIKI_WEBHOOK_HOSTS`). Destination details are encrypted at rest.
- **Discord:** A destination is a channel webhook URL, no bot needed. Destinations exist per workspace, per project or per person, each with its own event filter.
- **Signal:** Signal has no official HTTP API, so Tsumiki sends through a self-hosted [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api) gateway. Scopes, filters and test messages work as with Discord. The gateway has no login of its own and must not be publicly reachable.

## Diagrams and sketches

Diagrams are text, sketches are files. Both stay compatible with Obsidian.

- **Diagrams:** Mermaid blocks, so agents can write them as plain text. Mermaid loads only when a doc contains one.
- **Sketches:** Excalidraw JSON plus an SVG preview, embedded with `![[name.excalidraw]]`. The vault export writes `.excalidraw.md`, the format of the Obsidian Excalidraw plugin.
- **Why not tldraw:** Its SDK needs a license key in production, and the free hobby license covers only non-commercial use. That does not fit an open-source tool others may run commercially.

## Files

Uploaded files are stored in SQLite, so one backup contains everything. S3-compatible storage can follow without changing how files are used.

- **Types:** PNG, JPEG, WebP and GIF, up to 10 MB and 64 megapixels per image. The server detects the type from the content. The server does not accept SVG because it can contain scripts. Icons can still be chosen as SVG, see [Workspaces and sharing](#workspaces-and-sharing).
- **Access:** Only members of the workspace can load a file. Browsers ask again before they show a stored copy, so access ends with the membership or the session.
- **Metadata:** The server removes metadata such as the place where a photo was taken. Only the orientation and the color profile stay. This also applies to PNG, JPEG, WebP and GIF images inside sketches.
- **Storage limit:** The files and sketches of a workspace can take up 1 GB in total. Texts do not count. `TSUMIKI_WORKSPACE_STORAGE_MB` changes this for the instance. Uploads and imports beyond it are refused, existing files stay.
- **Unused images:** An image stays stored when its last embed is removed, so undoing an edit never breaks one.

## Theme

The default is the system setting. The choice is stored in the user profile and in a cookie, so the server renders the right theme and nothing flashes on load. Mermaid, Excalidraw and CodeMirror follow it.

## MCP for agents

Agents always act on behalf of a user, and every change lands in the activity log with the client name, for example "Alex via Claude".

- **OAuth** for MCP clients, **API keys** for CI, scripts and clients without an OAuth flow.
- **Scopes:** `read` and `write`, for one or more workspaces or limited to one project.
- **Several workspaces:** `list_projects`, `search` and `list_issues` cover all permitted workspaces and name the workspace of each result. Issue keys are only unique within a workspace. If a key exists in several, or a new todo does not say where it belongs, the tool returns an error that lists the workspaces instead of guessing, and the agent repeats the call with `workspaceId`.
- `create_issue` and `update_issue` accept due dates, snooze (UTC timestamp, `"indefinite"` or `null`) and reminders, so an agent can handle "remind me about this tomorrow" or "snooze this until Monday".

| Tool | Purpose | Scope |
| --- | --- | --- |
| `list_workspaces` | List the permitted workspaces | read |
| `list_projects` | List projects and their statuses | read |
| `search` | Full-text search across docs and issues | read |
| `list_issues` | Filter issues by status, label, priority, assignee, snoozed | read |
| `get_issue` | Issue with comments, relations and linked docs | read |
| `create_issue` | Create an issue, or a todo without a project | write |
| `update_issue` | Change fields, move status | write |
| `add_comment` | Comment on an issue | write |
| `get_doc` | Read a doc with backlinks | read |
| `create_doc` / `update_doc` | Write docs | write |

## Connectors

Sync runs only from GitHub and Azure DevOps into Tsumiki. Fields owned by the source are read-only, so the next sync never overwrites local changes.

| Field | Owner | Editable in Tsumiki |
| --- | --- | --- |
| Title, description | Source | No |
| GitHub status, open/closed or DevOps state | Source, mapped to a status category | No |
| Labels/tags from the source | Source | No |
| Assignee and due date | Source, if present | Only without a source value |
| Priority, effort, snooze | Tsumiki | Yes |
| Tsumiki labels, doc links, comments | Tsumiki | Yes |

- **Scope:** A connector binds one repository or DevOps project to one Tsumiki project. GitHub.com and Azure DevOps Services are supported. Owners and admins manage connectors.
- **Auth:** personal access tokens, encrypted at rest.
- **Updates:** polling every five minutes by default, with optional GitHub webhooks for publicly reachable instances.
- **Status mapping:** GitHub issue statuses map to fixed categories: Draft and Backlog to Backlog, Todo to Todo, In progress and In review to In Progress, Done to Done, Not planned and Duplicate to Cancelled. Within the category, a column with the same name is used (`In review` also matches `Review`), otherwise the first one. For issues without a GitHub status, `open` maps to Todo and `closed` to Done by default, and both can be changed per connector. Azure DevOps states depend on the process template, so each connector has a mapping table.
- **Import:** New issues and work items are imported only while open. Imported entries keep following the source when it closes.
- **Only my work items:** An Azure DevOps connector can be limited to work items assigned to the owner of its access token. The limit only decides what is imported. Issues that are already imported keep following the source, also after someone else is assigned.
- **Deleting issues of others:** If such a connector follows an issue that is no longer assigned to the owner of the token, owners and admins can delete it with its comments and history. Nothing changes at the source. The issue is imported again only if it is assigned back. The deletion is recorded in the activity log.
- **Interruptions:** If a connector is disconnected or an entry disappears, the issue and local changes stay and are marked as no longer synced. Reconnecting matches entries by external ID.
- **Assignees:** Owners and admins can map GitHub logins and Azure identities to members. Manual mappings take precedence over an exact email match. The first match is assigned, other and unknown names stay visible.
- **Due dates:** come from the GitHub milestone or the Azure work item. When the source removes an assignee or due date, the previously stored local value applies again.
- **Extensible:** Connectors share one interface so GitLab or Gitea can follow.

## Not built yet

Ideas that were deliberately postponed. None of them are scheduled.

- Attachments other than images
- Removing unused images
- Email (invitations and notifications)
- Daily notes, templates for docs and issues
- GitHub App instead of personal access tokens, GitLab and Gitea connectors
- Desktop app with Tauri

## Open questions

- Secure a domain and a GitHub organization for Tsumiki?
