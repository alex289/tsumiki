# Tsumiki

Self-hosted Markdown documentation and issue tracking for individuals and small teams.

The English interface supports email and passkey sign-in, optional OIDC, and personal and shared workspaces. Projects include live boards, filterable issue lists, Markdown descriptions and comments, relations, and activity history. Projects also include Markdown docs with wikilinks and backlinks. Todos, reminders, and a live inbox work across your workspaces.

## Run with Docker Compose

Install Git, Docker with the Compose plugin, and OpenSSL. Run these commands in a POSIX shell. If you already have the repository, start in its root directory and skip the first two lines.

```sh
git clone https://github.com/alex289/tsumiki.git
cd tsumiki
if [ ! -e .env ]; then
  (umask 077 && sed "s/^TSUMIKI_SECRET=$/TSUMIKI_SECRET=$(openssl rand -hex 32)/;s/^TSUMIKI_SETUP_TOKEN=$/TSUMIKI_SETUP_TOKEN=$(openssl rand -hex 32)/" .env.example > .env)
fi
docker compose up --build --wait --wait-timeout 90
curl --fail http://127.0.0.1:3000/api/health
```

Wait for `{"status":"ok"}`, then open [Tsumiki](http://localhost:3000). Find the generated `TSUMIKI_SETUP_TOKEN` in your local `.env` file for the first sign-in. Compose binds to loopback and keeps SQLite in the named volume mounted at `/data`. Use `docker compose down` to stop the app and preserve the volume.

## First sign-in

Use the exact origin in `TSUMIKI_URL`. For local development, open `http://localhost:3000`. For a hosted instance, set the public HTTPS URL before you register. Plain HTTP is only accepted for `localhost` and other loopback hosts, because browsers do not allow passkeys anywhere else. Passkeys are tied to the hostname.

Enter your name and email address, select **Create passkey**, and follow the device prompt. To sign in again, enter the same email address and select **Sign in with passkey**. Keep access to your passkey provider. There is no password fallback or email recovery.

By default, the first account requires the one-time setup token from `.env` and becomes the instance administrator. Keep the token private. After setup, remove `TSUMIKI_SETUP_TOKEN` from the configuration. The server rejects it for all subsequent signups.

To share a workspace, open **Settings**, create a shared workspace, and generate an invitation for the recipient’s email address. Send the link privately. The recipient signs in or registers with that address and accepts the invitation. A new invitation for the same address replaces the previous link. Tsumiki does not send email.

Under **Settings → Members**, owners and admins can cancel pending invitations and remove members. Only owners can remove admins, and owners cannot be removed. Removal ends access immediately, including API keys, agent connections and reminders in that workspace. Issues, docs and comments stay, and connectors the person set up pass to whoever removed them.

## Navigation and appearance

Use **Settings → Profile → Theme** to choose System, Light, or Dark. System follows device changes. The moon or sun button switches to an explicit theme. The preference follows your account across devices.

On phones, tap a status chip or swipe across the board to change columns. Tap **+** to add an issue in the visible column. The header switches projects and workspaces. **More** opens My issues, the issue list, Settings, and status management for admins and owners. Use the browser’s install or home screen action to launch Tsumiki in its own window. You still need a connection to your server.

Press **C** outside a text field to create an issue in the current project. **Ctrl+K** or **⌘K** opens search. **Escape** closes the current dialog.

## Projects and issues

Workspace owners and admins can create a project from **Projects** and choose a unique key and an effort mode. Use **Manage statuses** on the board to add or edit workflow stages. Review starts in the In Progress category. Done and Cancelled start collapsed. Select a column heading to expand or collapse it.

All members can create and edit issues, add labels, link issues, and post Markdown comments. Drag cards to reorder or change their status. Select a card to open its details and copy a direct link. The board and list support filtering by status, label, priority, and assignee.

Choose **Filter → Save view** to remember the current filters and board or list layout for a project. Members can save personal views. Owners and admins can also manage shared views for everyone in the workspace.

Live updates use Server-Sent Events at `/api/events`. If you run a reverse proxy, allow long-lived HTTP responses and disable buffering for this path. Allow request bodies of up to 128 MiB if you import large vaults or sketches.

Tsumiki limits sign-in attempts per client address and reads it from `X-Forwarded-For`, so the proxy must set this header. If requests pass more than one proxy, list their addresses or networks in `TSUMIKI_TRUSTED_PROXIES`, for example `172.16.0.0/12`. Otherwise all visitors share one limit.

## GitHub and Azure DevOps

Workspace owners and admins can connect a source in **Settings → Integrations → Connectors**. Create a Tsumiki project first. Each connection imports issues into one project and never writes to the source. Everyone in the workspace can read the imported content, including content from private repositories.

- For **GitHub.com**, enter `owner/repository` and a fine-grained personal access token with read access to Issues and repository metadata. Pull requests are skipped. The default mapping sends open issues to Todo and closed issues to Done.
- For **Azure DevOps Services**, enter `organization/project` and a personal access token with read access to projects and work items. Choose Agile, Scrum, CMMI or Basic. Add custom states with their exact source spelling. An unmapped state stops the sync and leaves the previous import intact.

Review the mapping before connecting. Each category uses its first status in project order. New imports skip closed GitHub issues and Azure work items mapped to Done or Cancelled. Once imported, an issue follows closures and reopenings. Change the title, description, workflow state or source labels at the source. Manage priority, effort, local labels, links and comments in Tsumiki.

Under **Assignee mapping**, map a GitHub login or Azure unique name to a workspace member. Explicit mappings override exact email matches. Tsumiki assigns the first matching member and shows all source names in issue details.

GitHub milestone deadlines and Azure work-item due dates appear in your time zone. You can edit the assignee or due date locally whenever the source leaves it empty. If a source value is added and later cleared, the previous local value returns.

Polling runs every five minutes by default. Change the interval in **Edit** or choose **Sync now**. For faster GitHub updates on publicly reachable instances, enable the signed webhook. In the repository’s webhook settings, enter the displayed payload URL and one-time signing secret, choose `application/json`, and subscribe to Issues and Milestones. Tsumiki verifies the signature and fetches fresh data from GitHub. To rotate the signing secret, save with the webhook disabled, then enable it again.

**Disconnect** removes the saved credentials. Disconnected issues and items missing from a successful poll stay in the project with a **No longer syncing** marker. Reconnect with a new token to resume by external ID and keep local work. Provider failures leave existing issues intact. Check the connector card for errors and replace expired tokens in **Edit**.

## Docs and search

Open **Docs** in a project to create a document or folder. All workspace members can organize and edit docs. The editor saves automatically, and Ctrl+S or ⌘S saves immediately. Select **Preview** to read the rendered Markdown.

Type `[[` to choose a doc from the current project or an issue from the active workspace. For example, `[[Release plan]]` links to a doc and `[[WEB-42]]` shows the issue title and status. Doc titles are unique per project. Renaming a doc updates its wikilinks in docs, editable issue descriptions, and comments. Inline and fenced code examples stay unchanged.

Use **Graph** to explore document links in the current project. Search highlights matches, including documents with no links. Select a node to open it.

Use a fenced `mermaid` block for diagrams. Preview follows your current theme. Choose **New sketch** to draw in Excalidraw, then use `![[Architecture.excalidraw]]` in a doc, issue description, or comment. Select the preview to edit the sketch.

Under **Docs → Vault**, any member can transfer a project’s folders, Markdown documents, and sketches as a ZIP. Sketches use the Obsidian Excalidraw plugin’s `.excalidraw.md` format. Imports reuse existing folders and reject conflicting file paths or titles before writing anything. Attachments such as images and the `.obsidian` settings folder are skipped. Keep ZIPs within 10,000 entries and 50 MiB uncompressed. Use the database backup for a full instance restore.

Use **Ctrl+K** or **⌘K** to find pages, projects, docs, issues, and comments in the active workspace. Type the start of one or more words or an issue key. Use the arrow keys to select a result and press Enter to open it.

## Todos and reminders

Press **Alt+T** anywhere to capture a todo in the active workspace. Try `Review release notes tomorrow at 9am` or `Backup prüfen Fr 18:00`. Select the date preview to keep the phrase in the title instead. The **All workspaces** view shows todos from each workspace you belong to. Selecting a todo from another workspace switches to it.

Select a todo to edit its deadline, assignee, priority, effort, labels, or reminders. **To project** assigns the next issue key and moves the todo into the first Todo status. The issue keeps its deadline and reminders.

Choose **Repeat** on a dated todo to repeat daily, weekly, or monthly. Completion creates the next occurrence on the original schedule, skipping missed dates and copying relative reminders. The time stays local across daylight saving changes. A monthly todo due January 31 uses the last day in February and returns to March 31. Moving a todo into a project ends repetition.

Use **Settings → Create calendar link** to subscribe to all open issues and todos with deadlines across your workspaces. Copy the private URL when it appears. Anyone with it can read titles and deadlines. Replacing or revoking the link stops access through the old URL.

Set your time zone in **Settings**. A date without a time stays current through the end of that local day. Automatic reminders start off. Enable them separately for timed and all-day deadlines in **Default reminders**. You can also add several private reminders to an issue or todo, either for a specific time or relative to the deadline.

**Inbox** includes reminders, overdue assignments, mentions, and updates to issues you watch. Mention a member with `@name` when their display name is unique or use `@person@example.org`. Snooze reminders for an hour, until 8 PM today, or until 8 AM tomorrow. The server checks for due reminders at startup and every minute.

## Agent connections

Open **Settings → Integrations** in the workspace you want to share. Copy the MCP endpoint into a Streamable HTTP client. Clients can use an HTTPS client metadata document or dynamic registration. Sign in, check the client ID, callback URL, permissions and workspace, then choose the entire workspace or one project before approving. Each connection requires consent.

For scripts, create a named API key and copy it before dismissing the dialog. Send it as a bearer token in the `Authorization` header to `/mcp`. Keep it out of query strings and logs. Select `read` for discovery, search and retrieval, `write` for changes, or both. A project restriction excludes projectless todos. All members can view and revoke their own connections. Revocation takes effect on the next request. The activity log identifies the user, client and access method.

## Notifications and webhooks

**Settings → Notifications** controls personal delivery by event across workspaces. Inbox delivery starts enabled. External delivery starts when you add a personal destination in **Settings → Integrations**. Owners and admins can also create destinations for a workspace or project with independent event filters. Personal reminders only go to personal channels. Invitations appear in the existing recipient’s inbox. Send the original invitation link privately so the recipient can join.

Related unread updates to one issue share an inbox entry for three minutes. Each external destination gets one message for updates in that window. Reminders bypass grouping. The delivery worker checks the durable queue every five seconds and retries failures after one, two and four minutes.

Add a Discord webhook URL or a generic HTTP endpoint, then use **Send test**. Discord messages contain a linked title, status color and summary. Generic receivers get a JSON POST with `title`, `message`, `url` and numeric `color`. Return a 2xx response. Redirects are rejected. Webhook URLs are encrypted with a key derived from `TSUMIKI_SECRET`. Keep that secret across upgrades and restores.

Generic webhooks require publicly routable HTTPS by default. To permit a self-hosted receiver, set `TSUMIKI_WEBHOOK_HOSTS=notify.lan,gotify` and recreate the container. Every user can target listed hosts over HTTP or HTTPS on any port, including private addresses. Use exact hostnames without schemes, ports or wildcards. The exception applies only to generic webhooks.

## Backup and restore

Run this from the Compose directory while Tsumiki is running. The bundled tool takes a consistent SQLite snapshot, including committed changes in the write-ahead log. It checks the snapshot before streaming it to the host. Allow space for a temporary database copy on the volume. Keep the snapshot and the original `.env` in protected storage off the host.

```sh
umask 077
mkdir -p backups
file="backups/tsumiki-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
docker compose exec -T tsumiki node .output/server/database.mjs backup > "$file.partial" &&
  mv "$file.partial" "$file"
```

To restore, use a fresh Compose project with the same configuration, including `TSUMIKI_SECRET` and the public hostname. Copy the backup into the project directory as `restore.sqlite`. Stop any instance using the same port first. The restore command checks the database and refuses to overwrite an existing one. The example uses a separate volume under the project name `tsumiki-restored`.

```sh
docker compose -p tsumiki-restored build &&
  docker compose -p tsumiki-restored run --rm -T --no-deps tsumiki node .output/server/database.mjs restore < restore.sqlite &&
  docker compose -p tsumiki-restored up --wait &&
  curl --fail http://127.0.0.1:3000/api/health
```

Sign in and verify your workspaces and docs before retiring the old volume. Keep using `-p tsumiki-restored` for this project. Back up before upgrades. Running the new image applies migrations automatically.

## Local development

Use Node.js 26 and pnpm 12.22.0. Create `.env` as above and stop the Compose service before using the same port for development.

```sh
pnpm install
pnpm dev
```

The development server uses `./data` by default. Both servers apply committed Drizzle migrations on startup. Run `pnpm db:generate` after schema changes and `pnpm db:migrate` to apply migrations manually. Use `pnpm build` and `pnpm start` for the production server.

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm exec playwright install --with-deps chromium --only-shell
pnpm test:e2e
```

## Configuration

| Variable                                                                      | Purpose                                                                                            |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `TSUMIKI_SECRET`                                                              | Required random secret, at least 32 characters. Keep it private.                                   |
| `TSUMIKI_SETUP_TOKEN`                                                         | Independent random secret, at least 32 characters. Needed for the first admin in invite mode only. |
| `TSUMIKI_URL`                                                                 | Public HTTPS origin or loopback development URL. Defaults to `http://localhost:3000`.              |
| `TSUMIKI_DATA_DIR`                                                            | SQLite directory. Compose sets this to `/data`.                                                    |
| `TSUMIKI_REGISTRATION`                                                        | One of `invite` (default), `open`, or `oidc-only`.                                                 |
| `TSUMIKI_WEBHOOK_HOSTS`                                                       | Comma-separated host exceptions for self-hosted webhooks. Empty by default.                        |
| `TSUMIKI_TRUSTED_PROXIES`                                                     | Comma-separated IP addresses or CIDR ranges of your reverse proxies. Empty by default.             |
| `TSUMIKI_OIDC_ISSUER`, `TSUMIKI_OIDC_CLIENT_ID`, `TSUMIKI_OIDC_CLIENT_SECRET` | Set all three together. Required for `oidc-only`.                                                  |

For OIDC, register `/api/auth/callback/oidc` on your instance URL with your identity provider.

See the [specification](docs/SPEC.md) and [design guide](docs/DESIGN.md) for product decisions and mockups. Work through [the plan](docs/PLAN.md) one milestone per session.

## Releases

Tsumiki uses Changesets to version the app and write its changelog. Run `pnpm changeset` with a user-facing change and commit the generated Markdown file. The pending initial minor change takes the private package from `0.0.0` to `0.1.0`.

Publishing is manual. When ready to release, follow these steps.

1. Run `pnpm release:prepare` locally. Review the version, generated changelog, and consumed changeset files. Run `pnpm format:check` and commit the release preparation to `main`.
2. On GitHub, open **Actions → Release → Run workflow** on `main` and enter the prepared version, for example `0.1.0`.
3. The workflow checks the version, runs CI, pushes the amd64 and arm64 image to GHCR, then creates the Git tag and GitHub release. Ordinary pushes and version preparation never publish. The app is private in npm and is never published there.

After publication, replace `build: .` in the Compose service with `image: ghcr.io/alex289/tsumiki:v0.1.0` for a pinned install. Use `docker compose pull && docker compose up --wait`. The workflow also updates `latest`. For a private package, sign in with `docker login ghcr.io` using an account with package read access.

## License

[MIT](LICENSE)
