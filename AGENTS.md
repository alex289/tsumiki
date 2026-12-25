# Tsumiki

Tsumiki is an open-source, self-hosted tool that combines Obsidian-style Markdown docs with Jira-style issue tracking, plus an MCP server so AI agents can work in it. One Docker container per instance, many workspaces per instance, SQLite as the only database.

Read what the task needs:

- `docs/SPEC.md`: product behaviour and the decisions behind it. Read the relevant section before changing behaviour.
- `docs/DESIGN.md`: interaction rules, token usage and components. Read it before changing UI.

If the spec and this file disagree, the spec wins. If something is not decided in the spec, ask before inventing product behaviour. When a decision changes, update the spec in the same commit.

## Stack

| Area | Choice |
| --- | --- |
| Framework | TanStack Start (React, Vite), file-based routing, server functions, server routes for API, MCP and webhooks |
| UI | shadcn/ui with Base UI primitives, Tailwind CSS, Geist and Geist Mono, lucide-react icons |
| Auth | Better Auth: email and passkey via the Passkey plugin, Generic OAuth for OIDC, Organization plugin (workspaces), API Key plugin, MCP plugin (needs the JWT plugin) |
| Database | SQLite via Drizzle ORM and better-sqlite3, WAL mode, FTS5 for search |
| Editor | CodeMirror 6 (Markdown) |
| Realtime | Server-Sent Events |
| MCP | Official TypeScript SDK v2 (`@modelcontextprotocol/server`), Streamable HTTP transport at `/mcp` |
| Lint and format | oxlint and oxfmt (oxfmt is beta: pin the version) |
| Tests | Vitest for unit and integration, Playwright for end-to-end |
| Package manager | pnpm |
| Runtime | Node.js LTS, multi-arch Docker image (amd64, arm64) |

Library APIs change. Before using a library for the first time in this repo, check its current docs instead of relying on memory, especially for TanStack Start, Better Auth and the MCP SDK.

## Commands

Keep these working at all times and update this section if they change:

```
pnpm install
pnpm dev            # dev server
pnpm build          # production build
pnpm start          # run the production build
pnpm lint           # oxlint
pnpm format         # oxfmt --write
pnpm format:check   # oxfmt --check
pnpm typecheck      # tsc --noEmit
pnpm test           # vitest run
pnpm test:e2e       # playwright test
pnpm test:e2e:build # tests tagged @build, against the output of pnpm build
pnpm changeset      # record a release note
pnpm db:generate    # drizzle-kit generate
pnpm db:migrate     # apply migrations (also runs automatically on server start)
docker compose up --build
```

## Project structure

```
src/
  routes/                # TanStack Start routes (pages, server routes)
  server/
    db/                  # drizzle schema, migrations, client
    auth/                # better-auth config and helpers
    domain/              # business logic per area: issues, docs, todos, notifications, ...
    mcp/                 # MCP server and tool definitions
    connectors/          # github, azure-devops behind one interface
    jobs/                # scheduler (reminders, connector polling)
  components/            # shared UI (shadcn components live in components/ui)
  lib/                   # client utilities
docs/                    # spec, design, brand assets
```

Business logic lives in `src/server/domain`. Server functions, API routes and MCP tools are thin wrappers that call the same domain functions, so UI and agents always behave the same way.

## Rules that must not be broken

- **Workspace isolation:** every table with content has `workspaceId`. Every read and write goes through a helper that requires the active workspace and checks membership. No query on content tables without a workspace filter. Write a test for every new domain function that proves a user cannot touch another workspace.
- **Authorization on the server:** never trust the client. Check role and membership in every server function, API route and MCP tool.
- **Agent actions are traceable:** changes made via MCP or API key are written to the activity log with their source (`ui`, `mcp`, `api_key`, `connector`) and the client name.
- **Secrets:** connector tokens and Discord webhook URLs are encrypted at rest (AES-256-GCM, key derived from `TSUMIKI_SECRET`). Never log secrets. Never commit `.env`.
- **Synced fields are read-only:** fields owned by GitHub or Azure DevOps cannot be edited in Tsumiki.
- **Markdown rendering is sanitized.** Mermaid runs with `securityLevel: 'strict'`.
- **Times are stored in UTC.** Display and relative reminders use the user's time zone from their profile.
- **Migrations** are generated with drizzle-kit, committed, and applied automatically on startup. Never edit a migration that has been committed.

## Conventions

- TypeScript strict. No `any` without a comment explaining why.
- Code, identifiers, comments and commit messages in English. UI text in English only. No translation layer is needed.
- Validate all input at the boundary with zod (server functions, API routes, MCP tool inputs, env vars).
- Use shadcn components before writing custom ones. Follow `docs/DESIGN.md` for tokens.
- Accessible by default: real buttons and links, labels on inputs, `aria-label` on icon-only buttons, keyboard reachable.
- Small, focused commits with Conventional Commit messages (`feat:`, `fix:`, `chore:` ...).

## How to work

1. Plan briefly, implement, and add or update tests.
2. Run `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test` and fix everything before committing. Run the e2e tests when a user flow changes, and `docker compose up --build` when the build or container changes.
3. Track new work in GitHub issues, not in a plan file in the repo.
4. If a decision is missing or the spec seems wrong, stop and ask instead of guessing.
