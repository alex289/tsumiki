import { ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { uploadImage } from '../lib/file-api'
import { imageLimit, imageTypes } from '../lib/files'
import { changedPart } from '../lib/changed-part'
import { movePlaces, type Place } from '../lib/places'
import { useProject } from './projects'
import { useSuggestions } from './suggestions'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

export function imageFiles(data: DataTransfer | null) {
  return Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'))
}
// Office apps add a picture of the copied text. Pasting the text is what people expect then.
export function pastedImages(data: DataTransfer | null) {
  const text = data?.types.includes('text/plain') && data.types.includes('text/html')
  return text ? [] : imageFiles(data)
}

// Uploads images to the current project and returns the Markdown that shows them.
export function useImageUpload() {
  const { view, account, reload } = useProject()
  const [running, setRunning] = useState(0)
  const [error, setError] = useState('')
  // One after the other, so that numbered names follow the order in which images were added.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  function upload(files: File[]) {
    setRunning((n) => n + 1)
    setError('')
    const result = queue.current.then(() => send(files))
    queue.current = result
    return result
  }
  async function send(files: File[]) {
    const embeds: string[] = []
    try {
      for (const file of files) {
        if (file.size > imageLimit) throw new Error('This image is too large. The limit is 10 MB.')
        const data = new FormData()
        data.set('workspaceId', account.active.id)
        data.set('projectId', view!.current!.id)
        data.set('file', file)
        const result = await uploadImage({ data })
        if ('error' in result) throw new Error(result.error)
        embeds.push('![[' + result.name + ']]')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the image.')
    } finally {
      setRunning((n) => n - 1)
    }
    if (embeds.length) void reload()
    return embeds.join('\n')
  }
  return { upload, error, uploading: running > 0 }
}

export function ImageButton({
  choose,
  disabled,
  size = 'icon',
}: {
  choose: (files: File[]) => void
  disabled?: boolean
  size?: 'icon' | 'icon-sm'
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        aria-label="Choose images"
        accept={imageTypes.join()}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          // Choosing the same file again has to count as a change.
          event.target.value = ''
          if (files.length) choose(files)
        }}
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size={size}
              aria-label="Insert image"
              disabled={disabled}
              onClick={() => input.current?.click()}
            />
          }
        >
          <ImagePlus />
        </TooltipTrigger>
        <TooltipContent>Insert image</TooltipContent>
      </Tooltip>
    </>
  )
}

// The cursor and the focus may have moved since the upload began.
function insertText(field: HTMLTextAreaElement, text: string, { from, to }: Omit<Place, 'id'>) {
  const { selectionStart: start, selectionEnd: end } = field
  const waiting = end === to && (start === end || start === from)
  const focused = document.activeElement
  field.focus({ preventScroll: true })
  field.setSelectionRange(from, to)
  // The only way to keep the undo history, although the name is deprecated.
  if (!document.execCommand('insertText', false, text)) {
    field.setRangeText(text, from, to, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (!waiting) {
    const behind = from + text.length
    const moved = (at: number) => (at <= from ? at : at < to ? behind : behind + at - to)
    field.setSelectionRange(moved(start), moved(end))
  }
  if (focused === field) return
  field.blur()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
}

// A text field for Markdown that suggests people, issues and docs. It takes images from the
// clipboard, by drag and drop or as files.
// The actions of the form share one row with the image button.
export function MarkdownTextarea({
  actions,
  ...props
}: ComponentProps<typeof Textarea> & { actions?: ReactNode }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { upload, uploading, error } = useImageUpload()
  const suggestions = useSuggestions(field, (text, from, to) => {
    field.current!.setSelectionRange(from, to)
    insertText(field.current!, text, { from, to })
  })
  // While a form is being sent, the field has to stay mounted, or a failure would lose the text.
  const { readOnly, disabled } = props
  useEffect(() => {
    // Keeps the form from being sent before the text contains the image.
    field.current?.setCustomValidity(uploading ? 'Wait until the image is uploaded.' : '')
  }, [uploading])
  // Running uploads, and the text that their places belong to.
  const places = useRef<readonly Place[]>([])
  const text = useRef('')
  const inserting = useRef(false)
  function follow(field: HTMLTextAreaElement) {
    if (inserting.current) return
    const change = changedPart(text.current, field.value)
    text.current = field.value
    if (change)
      places.current = movePlaces(places.current, { ...change, length: change.insert.length })
  }
  async function insert(files: File[]) {
    const id = Symbol()
    follow(field.current!)
    const { selectionStart: from, selectionEnd: to } = field.current!
    places.current = [...places.current, { id, from, to }]
    const embeds = await upload(files)
    if (embeds && field.current) {
      follow(field.current)
      const place = places.current.find((p) => p.id === id)!
      inserting.current = true
      insertText(field.current, embeds, place)
      inserting.current = false
      text.current = field.current.value
      places.current = movePlaces(places.current, { ...place, length: embeds.length }, id)
    }
    places.current = places.current.filter((p) => p.id !== id)
  }
  return (
    <div className="grid gap-1.5">
      <Textarea
        {...props}
        {...suggestions.fieldProps}
        ref={field}
        onKeyDown={(event) => {
          if (suggestions.onKeyDown(event)) return
          props.onKeyDown?.(event)
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
          event.preventDefault()
          event.currentTarget.form?.requestSubmit()
        }}
        onInput={(event) => {
          if (places.current.length) follow(event.currentTarget)
          suggestions.onInput(event.currentTarget, event.nativeEvent)
        }}
        onPaste={(event) => {
          const files = pastedImages(event.clipboardData)
          if (readOnly || !files.length) return
          event.preventDefault()
          void insert(files)
        }}
        onDragOver={(event) => {
          if (!readOnly && event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          const files = imageFiles(event.dataTransfer)
          if (readOnly || !files.length) return
          event.preventDefault()
          void insert(files)
        }}
      />
      {suggestions.popup}
      <div hidden={readOnly} className="flex items-center gap-2 text-xs text-subtle">
        <ImageButton size="icon-sm" choose={(files) => void insert(files)} disabled={disabled} />
        {uploading && <output>Uploading image…</output>}
        {error && (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        )}
        {actions && <div className="ml-auto flex gap-2">{actions}</div>}
      </div>
    </div>
  )
}
