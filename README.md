# <div align="center"><img src="https://raw.githubusercontent.com/alex289/tsumiki/refs/heads/main/public/icons/tsumiki-192.png" width="100"/> <br>Tsumiki</div>

<div align="center">
Self-hosted Markdown documentation and issue tracking<br><br>

<a href="https://github.com/alex289/tsumiki/releases"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/alex289/tsumiki/release.svg?logo=github&mode=dark&size=sm&variant=outline"><img alt="GitHub Release" src="https://shieldcn.dev/github/alex289/tsumiki/release.svg?logo=github&logoColor=%23181717&mode=light&size=sm&variant=outline"></picture></a>
<a href="https://github.com/alex289/tsumiki/issues"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/alex289/tsumiki/issues.svg?logo=github&mode=dark&size=sm&variant=outline"><img alt="GitHub Issues" src="https://shieldcn.dev/github/alex289/tsumiki/issues.svg?logo=github&logoColor=%23181717&mode=light&size=sm&variant=outline"></picture></a>
<a href="https://github.com/alex289/tsumiki/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/alex289/tsumiki/license.svg?logo=opensourceinitiative&logoColor=%233da639&mode=dark&size=sm&variant=outline"><img alt="License" src="https://shieldcn.dev/github/alex289/tsumiki/license.svg?logo=opensourceinitiative&logoColor=%233da639&mode=light&size=sm&variant=outline"></picture></a>
</div>

Tsumiki combines Obsidian-style Markdown docs with Jira-style issue tracking in a single self-hosted container backed by SQLite, with an MCP server so AI agents can work alongside you.

## Features

- **Boards & issues** – live Kanban board and filterable list with custom statuses, saved views, labels, relations, Markdown comments, and activity history
- **Markdown docs** – autosaving editor with wikilinks, backlinks, Mermaid diagrams, Excalidraw sketches, document graph, Obsidian vault ZIP import/export, and full-text search
- **My work** – assigned issues and todos from every workspace in one list, with a side panel, keyboard shortcuts, undo, and a command palette
- **Todos & reminders** – one-line entry for issues and todos with natural-language dates, recurring schedules, private iCal feeds, and a cross-workspace inbox
- **Workspaces & auth** – personal and shared workspaces with passkeys, any number of OIDC providers, and invite links
- **Issue connectors** – read-only sync from GitHub and Azure DevOps with polling and optional GitHub webhooks
- **Notifications** – per-event inbox preferences plus Discord, Signal and generic outgoing webhooks
- **AI agents via MCP** – OAuth or API-key scoped access at `${TSUMIKI_URL}/mcp` with traceable activity

## Getting Started

Tsumiki is self-hosted with Docker Compose. You need Docker with the Compose plugin and OpenSSL.

1. Clone the repository (or use the prebuilt `ghcr.io/alex289/tsumiki:latest` image):

   ```sh
   git clone https://github.com/alex289/tsumiki.git
   cd tsumiki
   ```

2. Create a `.env` file with generated secrets (see [Configuration](#configuration)):

   ```sh
   sed "s/^TSUMIKI_SECRET=$/TSUMIKI_SECRET=$(openssl rand -hex 32)/;s/^TSUMIKI_SETUP_TOKEN=$/TSUMIKI_SETUP_TOKEN=$(openssl rand -hex 32)/" .env.example > .env
   ```

3. Start it:

   ```sh
   docker compose up --build -d
   ```

The app is available at http://localhost:3000. Use `TSUMIKI_SETUP_TOKEN` from `.env` to create the first administrator passkey, then remove it from `.env`. SQLite data is stored in the `tsumiki-data` volume mounted at `/data`.

To back up the running SQLite database:

```sh
docker compose exec -T tsumiki /nodejs/bin/node .output/server/database.mjs backup > backup.sqlite
```

> [!NOTE]
> The port is published on `127.0.0.1` only. To expose Tsumiki publicly, put it behind a reverse proxy that terminates TLS, disables buffering for `/api/events`, and set `TSUMIKI_URL` to the public HTTPS address. Passkeys require HTTPS outside `localhost`.

### Configuration

All settings are configured via environment variables.

#### Basic

| Variable              | Default                 | Description                                                                                                       |
| --------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `TSUMIKI_SECRET`      | —                       | Random secret of at least 32 characters used to sign sessions and encrypt credentials. **Required.**              |
| `TSUMIKI_URL`         | `http://localhost:3000` | Public HTTPS origin (or loopback URL for local dev). Must match the hostname used for passkeys.                   |
| `TSUMIKI_SETUP_TOKEN` | —                       | One-time random token (32+ characters) required for the first admin in `invite` mode. Remove after initial setup. |

#### Optional

| Variable                       | Default  | Description                                                                                                                                                                                     |
| ------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TSUMIKI_DATA_DIR`             | `./data` | Directory for the SQLite database. Docker Compose sets this to `/data`.                                                                                                                         |
| `TSUMIKI_REGISTRATION`         | —        | Registration mode: `invite`, `open`, or `oidc-only`. When set, it cannot be changed in the app. When empty, the instance admin chooses it under **Settings → Account**, starting with `invite`. |
| `TSUMIKI_WORKSPACE_STORAGE_MB` | `1024`   | How many MB the icons, images and sketches of one workspace can take up in total.                                                                                                               |
| `TSUMIKI_WEBHOOK_HOSTS`        | —        | Comma-separated exact hostnames allowed for self-hosted generic webhooks and Signal gateways over HTTP or private networks.                                                                     |
| `TSUMIKI_TRUSTED_PROXIES`      | —        | Comma-separated proxy IPs or CIDR ranges for per-client rate limiting when behind multiple reverse proxies.                                                                                     |

#### OIDC providers

OIDC is optional. Each provider is identified by a numeric index `<n>` starting at `0`:

| Variable                         | Description                                                           |
| -------------------------------- | --------------------------------------------------------------------- |
| `TSUMIKI_OIDC_<n>_NAME`          | Display name on the login screen. **Required.**                       |
| `TSUMIKI_OIDC_<n>_ISSUER`        | Issuer URL without `/.well-known/openid-configuration`. **Required.** |
| `TSUMIKI_OIDC_<n>_CLIENT_ID`     | OIDC client ID. **Required.**                                         |
| `TSUMIKI_OIDC_<n>_CLIENT_SECRET` | OIDC client secret. **Required.**                                     |

Register `${TSUMIKI_URL}/api/auth/callback/<n>` as the redirect URI with each provider, for example `https://tsumiki.example.com/api/auth/callback/0`.

Keep the index of a provider once people have signed in with it, because their accounts belong to it. You can remove a provider without renumbering the others.

An account belongs to the method it was created with. Signing in through another provider with the same email address is refused.

### Signal notifications

Signal has no official HTTP API, so Tsumiki sends through your own [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api) gateway.

1. Run the gateway on a network Tsumiki can reach and link or register a sender number as described in its README. Prefer a `json-rpc` or `native` mode, `normal` starts a JVM for every message.
2. If the gateway uses HTTP or a private address, add its hostname to `TSUMIKI_WEBHOOK_HOSTS`, for example `signal-cli-rest-api`.
3. Add a Signal destination under **Settings → Integrations** with the gateway URL (for example `http://signal-cli-rest-api:8080`), the sender number, and a phone number or `group.…` ID as recipient.

> [!WARNING]
> The gateway has no authentication. Anyone who can reach it can send messages from your number, so keep it on a private network. Allowing its hostname also lets every Tsumiki user add destinations that use it.

## Development

Requires Node.js 26 and pnpm 12.

```sh
pnpm install
pnpm dev
```

## License

[MIT](LICENSE)
