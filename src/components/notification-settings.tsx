import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { channels, channelLabels, enabled, groups, groupLabels } from '../lib/notifications'
import { preferences } from '../lib/notification-api'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'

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
          className="grid min-w-0 gap-4"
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
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-auto px-0 pb-2 text-subtle" scope="col">
                  Event
                </TableHead>
                {channels.map((channel) => (
                  <TableHead
                    key={channel}
                    scope="col"
                    className="h-auto px-1 pb-2 text-center text-xs text-subtle"
                  >
                    {channelLabels[channel]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => (
                <TableRow key={group} className="hover:bg-transparent">
                  <TableCell className="px-0 py-2 font-normal whitespace-normal" scope="row">
                    {groupLabels[group]}
                  </TableCell>
                  {channels.map((channel) => {
                    const available = view.configured.includes(channel)
                    return (
                      <TableCell key={channel} className="py-2 text-center">
                        <div className="inline-flex justify-center">
                          <Checkbox
                            aria-label={groupLabels[group] + ' · ' + channelLabels[channel]}
                            disabled={!available || state === 'saving'}
                            checked={available && enabled(view.settings, channel, group)}
                            onCheckedChange={(checked) => {
                              setState('ready')
                              setView({
                                ...view,
                                settings: {
                                  ...view.settings,
                                  [channel]: {
                                    ...view.settings[channel],
                                    [group]: checked,
                                  },
                                },
                              })
                            }}
                          />
                        </div>
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
