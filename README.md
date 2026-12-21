# Tsumiki

Self-hosted Markdown documentation and issue tracking for individuals and small teams.

The English interface supports email and passkey sign-in, optional OIDC, and personal and shared workspaces. Projects include live boards, filterable issue lists, Markdown descriptions and comments, relations, and activity history. Projects also include Markdown docs with wikilinks and backlinks. Todos, reminders, and a live inbox work across your workspaces.

## Run with Docker Compose

From the repository root, create a local configuration on the first run. Keep the generated secret across upgrades.

```sh
if [ ! -e .env ]; then
  (umask 077 && sed "s/^TSUMIKI_SECRET=$/TSUMIKI_SECRET=$(openssl rand -hex 32)/;s/^TSUMIKI_SETUP_TOKEN=$/TSUMIKI_SETUP_TOKEN=$(openssl rand -hex 32)/" .env.example > .env)
fi
docker compose up --build --wait
curl --fail http://127.0.0.1:3000/api/health
```

Open [Tsumiki](http://localhost:3000) and press Ctrl+K or ⌘K to jump to a page. Compose binds to loopback and keeps SQLite in the named volume mounted at `/data`. Use `docker compose down` to stop the app and preserve the volume.

## First sign-in

Use the exact origin in `TSUMIKI_URL`. For local development, open `http://localhost:3000`. For a hosted instance, set the public HTTPS URL before you register. Passkeys are tied to the hostname.

Enter your name and email address, select **Create passkey**, and follow the device prompt. To sign in again, enter the same email address and select **Sign in with passkey**. Keep access to your passkey provider. There is no password fallback or email recovery.

By default, the first account requires the one-time setup token from `.env` and becomes the instance administrator. Keep the token private. After setup, remove `TSUMIKI_SETUP_TOKEN` from the configuration. The server rejects it for all subsequent signups.

To share a workspace, open **Settings**, create a shared workspace, and generate an invitation for the recipient’s email address. Send the link privately. The recipient signs in or registers with that address and accepts the invitation. Tsumiki does not send email.

## Projects and issues

Workspace owners and admins can create a project from **Projects** and choose a unique key and an effort mode. Use **Manage statuses** on the board to add or edit workflow stages. Review starts in the In Progress category. Done and Cancelled start collapsed. Select a column heading to expand or collapse it.

All members can create and edit issues, add labels, link issues, and post Markdown comments. Drag cards to reorder or change their status. Select a card to open its details and copy a direct link. The board and list support filtering by status, label, priority, and assignee.

Live updates use Server-Sent Events at `/api/events`. If you run a reverse proxy, allow long-lived HTTP responses and disable buffering for this path.

## Docs and search

Open **Docs** in a project to create a document or folder. All workspace members can organize and edit docs. The editor saves automatically, and Ctrl+S or ⌘S saves immediately. Select **Preview** to read the rendered Markdown.

Type `[[` to choose a doc from the current project or an issue from the active workspace. For example, `[[Release plan]]` links to a doc and `[[WEB-42]]` shows the issue title and status. Doc titles are unique per project. Renaming a doc updates its wikilinks in docs, issue descriptions, and comments. Inline and fenced code examples stay unchanged.

Use **Ctrl+K** or **⌘K** to find pages, projects, docs, issues, and comments in the active workspace. Type the start of one or more words or an issue key. Use the arrow keys to select a result and press Enter to open it.

## Todos and reminders

Press **Alt+T** anywhere to capture a todo in the active workspace. Try `Review release notes tomorrow at 9am` or `Backup prüfen Fr 18:00`. Select the date preview to keep the phrase in the title instead. The **All workspaces** view shows todos from each workspace you belong to. Selecting a todo from another workspace switches to it.

Select a todo to edit its deadline, assignee, priority, effort, labels, or reminders. **To project** assigns the next issue key and moves the todo into the first Todo status. The issue keeps its deadline and reminders.

Set your time zone in **Settings**. A date without a time stays current through the end of that local day. Automatic reminders start off. Enable them separately for timed and all-day deadlines in **Default reminders**. You can also add several private reminders to an issue or todo, either for a specific time or relative to the deadline.

**Inbox** includes reminders, overdue assignments, mentions, and updates to issues you watch. Mention a member with `@name` when their display name is unique or use `@person@example.org`. Snooze reminders for an hour, until 8 PM today, or until 8 AM tomorrow. The server checks for due reminders at startup and every minute.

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
| `TSUMIKI_URL`                                                                 | Public HTTPS origin or local development URL. Defaults to `http://localhost:3000`.                 |
| `TSUMIKI_DATA_DIR`                                                            | SQLite directory. Compose sets this to `/data`.                                                    |
| `TSUMIKI_REGISTRATION`                                                        | One of `invite` (default), `open`, or `oidc-only`.                                                 |
| `TSUMIKI_OIDC_ISSUER`, `TSUMIKI_OIDC_CLIENT_ID`, `TSUMIKI_OIDC_CLIENT_SECRET` | Set all three together. Required for `oidc-only`.                                                  |

For OIDC, register `/api/auth/callback/oidc` on your instance URL with your identity provider.

See the [specification](docs/SPEC.md) and [design guide](docs/DESIGN.md) for product decisions and mockups. Work through [the plan](docs/PLAN.md) one milestone per session.
