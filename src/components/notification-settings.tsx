import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { channels, channelLabels, enabled, groups, groupLabels } from '../lib/notifications'
import { preferences } from '../lib/notification-api'
import { Button } from './ui/button'

export function NotificationSettings({ workspaceId }: { workspaceId: string }) {
  const [view, setView] = useState<Awaited<ReturnType<typeof preferences>>>()
  const [state, setState] = useState<'ready' | 'saving' | 'failed' | 'saved'>('ready')
  useEffect(() => {
    preferences({ data: { workspaceId } }).then(setView, () => setState('failed'))
  }, [workspaceId])
  return (
    <>
      <p className="text-sm text-subtle">
        These settings apply across your workspaces. Add a personal destination in{' '}
        <Link to="/settings/integrations" className="underline">
          Integrations
        </Link>{' '}
        to enable external delivery.
      </p>
      {view && (
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            setState('saving')
            preferences({ data: { workspaceId, settings: view.settings } }).then(
              (result) => {
                setView(result)
                setState('saved')
              },
              () => setState('failed'),
            )
          }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-subtle">
                  <th className="pb-2 text-left font-medium" scope="col">
                    Event
                  </th>
                  {channels.map((channel) => (
                    <th key={channel} scope="col" className="px-1 pb-2 text-xs font-medium">
                      {channelLabels[channel]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group} className="border-t">
                    <th scope="row" className="py-2 text-left font-normal">
                      {groupLabels[group]}
                    </th>
                    {channels.map((channel) => {
                      const available = view.configured.includes(channel)
                      return (
                        <td key={channel} className="text-center">
                          <input
                            type="checkbox"
                            className="size-4 cursor-pointer align-middle accent-brand disabled:cursor-not-allowed"
                            aria-label={groupLabels[group] + ' · ' + channelLabels[channel]}
                            disabled={!available || state === 'saving'}
                            checked={available && enabled(view.settings, channel, group)}
                            onChange={(event) => {
                              setState('ready')
                              setView({
                                ...view,
                                settings: {
                                  ...view.settings,
                                  [channel]: {
                                    ...view.settings[channel],
                                    [group]: event.target.checked,
                                  },
                                },
                              })
                            }}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={state === 'saving'}>
              Save notifications
            </Button>
            {state === 'saved' && (
              <output className="text-xs text-subtle">Notifications saved</output>
            )}
          </div>
        </form>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          Could not load or save notification settings. Reload and try again.
        </p>
      )}
    </>
  )
}
