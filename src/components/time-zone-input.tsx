import { Autocomplete } from '@base-ui/react/autocomplete'
import { Input } from './ui/input'

const zones = ['UTC', ...Intl.supportedValuesOf('timeZone')]

export function TimeZoneInput({ value }: { value: string }) {
  return (
    <Autocomplete.Root name="timeZone" required items={zones} defaultValue={value} limit={50}>
      <Autocomplete.Input id="zone" render={<Input />} />
      <Autocomplete.Portal>
        <Autocomplete.Positioner sideOffset={4} className="z-50">
          <Autocomplete.Popup className="max-h-[min(var(--available-height),16rem)] w-(--anchor-width) overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
            <Autocomplete.Empty className="p-2 text-xs text-subtle empty:hidden">
              No matching time zones
            </Autocomplete.Empty>
            <Autocomplete.List>
              {(zone: string) => (
                <Autocomplete.Item
                  key={zone}
                  value={zone}
                  className="cursor-pointer rounded-sm px-2 py-1.5 text-[13px] data-highlighted:bg-accent"
                >
                  {zone}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  )
}
