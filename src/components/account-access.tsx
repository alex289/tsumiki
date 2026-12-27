import { useEffect, useState } from 'react'
import { useHydrated, useSearch } from '@tanstack/react-router'
import { Fingerprint } from 'lucide-react'
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
} from '@simplewebauthn/browser'
import { z } from 'zod'
import { BlockScene } from './block-scene'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { authClient } from '../lib/auth-client'
import {
  clearPendingPushSignOutCleanup,
  clearPushOptInUser,
  closeDisplayedNotifications,
  hasPendingPushSignOutCleanup,
  markPendingPushSignOutCleanup,
  unsubscribeBrowserPush,
} from '../lib/browser-notifications'
import { inviteSchema, type Invite } from '../lib/workspace'
import { updateAccount, type loadAccount } from '../lib/account'
import icon from '../../docs/brand/tsumiki-app-icon.svg'

type View = Awaited<ReturnType<typeof loadAccount>>

export async function authRequest(path: string, body: object = {}) {
  return fetch('/api/auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// Signs out on the server first (cascading any session-bound push subscriptions),
// then clears the local browser subscription and displayed notifications with a bounded wait.
// If cleanup times out or fails (e.g. expired cookie), the signed-out screen retries it on load.
export async function signOutAccount(): Promise<boolean> {
  const res = await authRequest('sign-out')
  if (!res.ok) return false
  clearPushOptInUser()
  markPendingPushSignOutCleanup()
  await Promise.race([
    Promise.all([
      unsubscribeBrowserPush()
        .then((result) => {
          if (result.ok) clearPendingPushSignOutCleanup()
        })
        .catch(() => null),
      closeDisplayedNotifications().catch(() => {}),
    ]),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
  ])
  return true
}

export function AccountAccess({ view, children }: { view: View; children: React.ReactNode }) {
  const [invite, setInvite] = useState<Invite>()
  useEffect(() => {
    if (view.account || !hasPendingPushSignOutCleanup()) return
    void Promise.all([
      unsubscribeBrowserPush()
        .then((result) => {
          if (result.ok) clearPendingPushSignOutCleanup()
        })
        .catch(() => null),
      closeDisplayedNotifications().catch(() => {}),
    ])
  }, [view.account])
  useEffect(() => {
    function readInvite() {
      const parsed = inviteSchema.safeParse(
        Object.fromEntries(new URLSearchParams(location.hash.slice(1))),
      )
      setInvite(parsed.success ? parsed.data : undefined)
    }
    readInvite()
    window.addEventListener('hashchange', readInvite)
    return () => window.removeEventListener('hashchange', readInvite)
  }, [])
  if (view.account && !invite) return children
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <div className="w-full max-w-[390px]">
        <div className="mb-7 flex items-center justify-center gap-2.5 text-[22px] font-semibold tracking-[-0.03em]">
          <img alt="" src={icon} width={34} height={34} />
          tsumiki
        </div>
        <Card className="gap-0 py-0 shadow-xs">
          <BlockScene />
          <CardContent className="p-7">
            {view.account && invite ? (
              <AcceptInvite email={view.account.email} invite={invite} />
            ) : (
              <Login key={invite?.invitationId} policy={view.policy} invite={invite} />
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  )
}

function AcceptInvite({ email, invite }: { email: string; invite: Invite }) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function accept() {
    setPending(true)
    try {
      const result = await updateAccount({ data: { action: 'accept', ...invite } })
      if (result.error) setError(result.error)
      else location.replace('/settings#workspace')
    } catch {
      setError('Unable to accept this invitation.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Workspace invitation</h1>
      <p className="text-subtle">Join this workspace as {email}?</p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Button disabled={pending} onClick={accept}>
        Accept invitation
      </Button>
      <Button
        variant="outline"
        onClick={async () => {
          if (await signOutAccount()) location.reload()
        }}
      >
        Use another account
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          location.hash = ''
        }}
      >
        Cancel
      </Button>
    </div>
  )
}

const signInErrors = new Map([
  [
    'account_not_linked',
    'An account with this email address already exists. Sign in the way you did before.',
  ],
  [
    'registration_not_allowed',
    'You need an invitation to create an account. Open your invitation link and try again.',
  ],
  ['access_denied', 'The sign-in was canceled.'],
])
const signInFailed = 'Unable to sign in. Please try again.'

// The current address including an invitation, without the error of an earlier attempt.
function returnUrl() {
  const url = new URL(location.href)
  url.searchParams.delete('error')
  return url.href
}

function LastUsed({ className }: { className?: string }) {
  return (
    <Badge variant="secondary" className={className}>
      Last used
    </Badge>
  )
}

function Login({ policy, invite }: { policy: View['policy']; invite?: Invite }) {
  const setup = policy.first && policy.mode === 'invite'
  const canCreate = policy.mode === 'open' || setup || (!!invite && policy.mode === 'invite')
  const [create, setCreate] = useState(canCreate && (!!invite || policy.first))
  const { error: failure } = useSearch({ from: '__root__' })
  const [error, setError] = useState(failure ? (signInErrors.get(failure) ?? signInFailed) : '')
  const [busy, setBusy] = useState(false)
  const providers = setup ? [] : policy.providers
  const passkey = create || policy.passkeys
  const hydrated = useHydrated()
  // The hint only helps when there is a choice between methods to sign in with.
  const lastUsed =
    hydrated && !create && providers.length + Number(passkey) > 1
      ? authClient.getLastUsedLoginMethod()
      : null
  const title = setup ? 'Set up Tsumiki' : create ? 'Create account' : 'Sign in'

  async function redirect(provider: string) {
    setBusy(true)
    setError('')
    try {
      const response = await authRequest('sign-in/social', {
        provider,
        callbackURL: returnUrl(),
        errorCallbackURL: returnUrl(),
        disableRedirect: true,
        additionalData: invite,
      })
      const result = z
        .object({ url: z.url({ protocol: /^https?$/ }) })
        .safeParse(await response.json())
      if (!response.ok || !result.success) throw new Error()
      location.assign(result.data.url)
    } catch {
      setError(signInFailed)
      setBusy(false)
    }
  }

  async function submit(data: FormData) {
    setBusy(true)
    setError('')
    try {
      if (!window.isSecureContext || !browserSupportsWebAuthn()) {
        setError('Passkeys require a supported browser and HTTPS or localhost.')
        return
      }
      const { email, name, ...fields } = Object.fromEntries(data)
      const registration = { ...fields, ...invite }
      const options = create
        ? await authRequest('passkey/generate-register-options', { email, name, ...registration })
        : await fetch('/api/auth/passkey/generate-authenticate-options', { cache: 'no-store' })
      if (!options.ok) {
        setError(
          create
            ? 'Check your registration details or sign in with an existing account.'
            : 'Unable to start sign-in. Please try again.',
        )
        return
      }
      const optionsJSON = await options.json()
      const response = create
        ? await authRequest('passkey/verify-registration', {
            createSession: true,
            response: { ...(await startRegistration({ optionsJSON })), registration },
          })
        : await authRequest('passkey/verify-authentication', {
            response: await startAuthentication({ optionsJSON }),
          })
      if (!response.ok) {
        setError(
          create
            ? 'Unable to create your account. Check your registration details and try again.'
            : 'Unable to sign in with this passkey. Please try again.',
        )
        return
      }
      if (failure) location.replace(returnUrl())
      else location.reload()
    } catch (error) {
      setError(
        error instanceof WebAuthnError || error instanceof DOMException
          ? 'The passkey prompt was canceled or unavailable. Please try again.'
          : signInFailed,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
      {setup && (
        <p className="mt-2 text-subtle">
          {policy.setupConfigured
            ? 'Create the first administrator account with your one-time setup token.'
            : 'Set TSUMIKI_SETUP_TOKEN on the server and restart Tsumiki to create the first administrator.'}
        </p>
      )}
      {invite && (
        <p className="mt-2 text-subtle">Use the email address that received this invitation.</p>
      )}
      {create && (
        <p className="mt-2 text-subtle">
          Save a passkey on your device or in a password manager to sign in.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-destructive">
          {error}
        </p>
      )}
      {providers.length > 0 && (
        <div className="mt-5 grid gap-2">
          {providers.map((provider) => (
            <Button
              key={provider.id}
              disabled={busy || !hydrated}
              className="h-9 w-full"
              variant="outline"
              onClick={() => redirect(provider.id)}
            >
              <span className="truncate">Continue with {provider.name}</span>
              {lastUsed === provider.id && <LastUsed className="bg-brand/10 text-agent" />}
            </Button>
          ))}
        </div>
      )}
      {!passkey && !providers.length && (
        <p className="mt-4 text-subtle">
          No sign-in method is available. Ask your administrator to check the server configuration.
        </p>
      )}
      {passkey && (
        <form
          className="mt-5 grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit(new FormData(event.currentTarget))
          }}
        >
          {create && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="name">Name</Label>
                <Input
                  disabled={!hydrated || busy}
                  id="name"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={100}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  disabled={!hydrated || busy}
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </div>
            </>
          )}
          {setup && (
            <div className="grid gap-1.5">
              <Label htmlFor="setupToken">Setup token</Label>
              <Input
                disabled={!hydrated || busy}
                id="setupToken"
                name="setupToken"
                type="password"
                autoComplete="off"
                required
              />
            </div>
          )}
          <Button
            className="mt-1 h-9"
            type="submit"
            disabled={!hydrated || busy || (setup && !policy.setupConfigured)}
          >
            <Fingerprint />
            {busy ? 'Please wait…' : create ? 'Create passkey' : 'Sign in with passkey'}
            {lastUsed === 'passkey' && !busy && (
              <LastUsed className="bg-primary-foreground/15 text-primary-foreground" />
            )}
          </Button>
        </form>
      )}
      {canCreate && !setup && !(create && policy.first) && (
        <Button
          variant="link"
          disabled={!hydrated || busy}
          className="mt-3 w-full text-subtle"
          onClick={() => {
            setError('')
            setCreate(!create)
          }}
        >
          {create ? 'Already have an account? Sign in' : 'Create account'}
        </Button>
      )}
    </>
  )
}
