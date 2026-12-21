# Tsumiki

Self-hosted Markdown documentation and issue tracking for individuals and small teams.

The English interface supports email and passkey sign-in, optional OIDC, and personal and shared workspaces. The board, issue list, todos, inbox, and docs are empty views pending the next [milestones](docs/PLAN.md).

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
