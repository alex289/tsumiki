import { FileText } from 'lucide-react'
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { getTargets } from '../lib/doc-api'
import { suggest, type Suggestion } from '../lib/suggest'
import { textRect } from '../lib/text-rect'
import type { WikiTarget } from '../lib/wiki'
import { Avatar } from './issue-badges'
import { useProject } from './projects'
import { Popover, PopoverContent } from './ui/popover'

// Boards do not load what a text can link to. A new issue asks for it once someone writes.
function useTargets() {
  const { view, account } = useProject()
  const [loaded, setLoaded] = useState<WikiTarget[]>([])
  const projectId = view?.current?.id
  const missing = !view?.targets.length
  async function load() {
    if (!missing || !projectId) return
    // Without them, the text can still be written.
    const data = { workspaceId: account.active.id, projectId }
    setLoaded(await getTargets({ data }).catch(() => []))
  }
  return { targets: missing ? loaded : view.targets, projectId, load }
}

type Typed = { text: string; at: number; active: number }

// Suggestions for "[[", "@" and "#" in a text field. The focus stays in the field.
export function useSuggestions(
  field: RefObject<HTMLTextAreaElement | null>,
  insert: (text: string, from: number, to: number) => void,
) {
  const { account } = useProject()
  const { targets, projectId, load } = useTargets()
  const { members } = account
  const listId = useId()
  // The text and the cursor while suggestions are wanted, and the highlighted option.
  const [typed, setTyped] = useState<Typed | null>(null)
  const text = typed?.text
  const at = typed?.at
  const list = useMemo(
    () =>
      text === undefined || at === undefined
        ? null
        : suggest(text, at, { targets, members, projectId }),
    [text, at, targets, members, projectId],
  )
  const active = list && typed ? Math.min(typed.active, list.options.length - 1) : 0
  const from = list?.from
  const anchor = useMemo(
    () => () =>
      field.current && from !== undefined
        ? {
            contextElement: field.current,
            getBoundingClientRect: () => textRect(field.current!, from),
          }
        : null,
    [field, from],
  )
  const close = () => setTyped(null)
  function read({ value, selectionStart, selectionEnd }: HTMLTextAreaElement) {
    setTyped(
      selectionStart === selectionEnd ? { text: value, at: selectionStart, active: 0 } : null,
    )
  }
  function choose(option: Suggestion) {
    if (!list) return
    insert(option.insert, list.from, list.to)
    close()
  }

  const popup: ReactNode = (
    <Popover open={!!list} onOpenChange={(open) => !open && close()}>
      <PopoverContent
        id={listId}
        // Native lists cannot open at the cursor of a text field.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="listbox"
        aria-label="Suggestions"
        anchor={anchor}
        align="start"
        // At the edge of the window it moves over, but stays at the text.
        collisionAvoidance={{ side: 'flip', align: 'shift' }}
        initialFocus={false}
        finalFocus={false}
        className="max-h-[min(18rem,var(--available-height))] w-max max-w-[min(22rem,calc(100vw-1rem))] min-w-52 gap-0 overflow-y-auto p-1 text-[13px]"
        // A click must not take the focus from the text.
        onMouseDown={(event) => event.preventDefault()}
      >
        {list?.options.map((option, index) => (
          // The keyboard reaches the options through the field.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={option.id}
            id={listId + index}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            ref={index === active ? reveal : undefined}
            className="flex min-h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-accent aria-selected:bg-brand/10 aria-selected:text-agent max-md:min-h-11"
            onClick={() => choose(option)}
          >
            <Option option={option} />
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
  return {
    popup,
    fieldProps: {
      'aria-autocomplete': 'list',
      'aria-controls': list ? listId : undefined,
      'aria-activedescendant': list ? listId + active : undefined,
      onFocus: () => void load(),
      onBlur: close,
      onSelect(event: { currentTarget: HTMLTextAreaElement }) {
        // Typing reports the same position again and must keep the highlighted option.
        const { value, selectionStart, selectionEnd } = event.currentTarget
        if (typed && (selectionStart !== selectionEnd || selectionStart !== at || value !== text))
          read(event.currentTarget)
      },
    } as const,
    // Pasted text and files that arrive later are not the start of a mention.
    onInput(field: HTMLTextAreaElement, event: Event) {
      const type = event instanceof InputEvent ? event.inputType : ''
      if (/^(?:insert(?:Composition)?Text|delete)/.test(type)) read(field)
      else close()
    },
    // Returns whether the key was meant for the list.
    onKeyDown(event: KeyboardEvent) {
      if (!list || !typed || event.nativeEvent.isComposing) return false
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
      const { key } = event
      const count = list.options.length
      if (key === 'ArrowDown' || key === 'ArrowUp')
        setTyped({ ...typed, active: (active + (key === 'ArrowDown' ? 1 : count - 1)) % count })
      else if (key === 'Enter' || key === 'Tab') choose(list.options[active])
      else if (key === 'Escape') {
        close()
        // It must not also close the dialog around the field.
        event.stopPropagation()
      } else return false
      event.preventDefault()
      return true
    },
  }
}

function reveal(element: HTMLElement | null) {
  element?.scrollIntoView({ block: 'nearest' })
}

function Option({ option }: { option: Suggestion }) {
  if (option.kind === 'person')
    return (
      <>
        <Avatar id={option.id} />
        <span className="max-w-2/3 shrink-0 truncate">{option.name}</span>
        <span className="ml-auto truncate pl-3 text-xs text-subtle">{option.email}</span>
      </>
    )
  const { target } = option
  if (target.kind === 'doc')
    return (
      <>
        <FileText size={14} className="shrink-0 text-subtle" />
        <span className="truncate">{target.title}</span>
        <span className="ml-auto pl-3 text-xs text-subtle">Doc</span>
      </>
    )
  return (
    <>
      <span
        aria-hidden
        className="mx-[3px] size-2 shrink-0 rounded-full"
        style={{ background: target.color }}
      />
      <span className="shrink-0 font-mono text-xs text-subtle">{target.key}</span>
      <span className="truncate">{target.title}</span>
      <span className="ml-auto shrink-0 pl-3 text-xs text-subtle">{target.status}</span>
    </>
  )
}
