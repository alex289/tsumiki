import { ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { uploadImage } from '../lib/file-api'
import { imageLimit, imageTypes } from '../lib/files'
import { useProject } from './projects'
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
  async function upload(files: File[]) {
    setRunning((n) => n + 1)
    setError('')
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

// The text, cursor and focus may have changed since the upload began.
function insertText(
  field: HTMLTextAreaElement,
  text: string,
  before: string,
  start: number,
  end: number,
) {
  const { selectionStart, selectionEnd } = field
  const untouched = field.value === before && selectionStart === start && selectionEnd === end
  const at = field.value.startsWith(before.slice(0, end)) ? end : selectionEnd
  const from = untouched ? start : at
  const focused = document.activeElement
  field.focus({ preventScroll: true })
  field.setSelectionRange(from, at)
  // The only way to keep the undo history, although the name is deprecated.
  if (!document.execCommand('insertText', false, text)) field.setRangeText(text, from, at, 'end')
  if (!untouched) {
    const moved = (position: number) => (position > at ? position + text.length : position)
    const waiting = selectionStart === at && selectionEnd === at
    if (!waiting) field.setSelectionRange(moved(selectionStart), moved(selectionEnd))
  }
  if (focused instanceof HTMLElement && focused !== document.body)
    focused.focus({ preventScroll: true })
}

// A text field for Markdown that takes images from the clipboard, by drag and drop or as files.
export function MarkdownTextarea(props: ComponentProps<typeof Textarea>) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { upload, uploading, error } = useImageUpload()
  // While a form is being sent, the field has to stay mounted, or a failure would lose the text.
  const { readOnly, disabled } = props
  useEffect(() => {
    // Keeps the form from being sent before the text contains the image.
    field.current?.setCustomValidity(uploading ? 'Wait until the image is uploaded.' : '')
  }, [uploading])
  // One after the other, so that images added in a row keep their order.
  const queue = useRef(Promise.resolve())
  function insert(files: File[]) {
    queue.current = queue.current.then(async () => {
      if (!field.current) return
      const { value, selectionStart, selectionEnd } = field.current
      const text = await upload(files)
      if (text && field.current)
        insertText(field.current, text, value, selectionStart, selectionEnd)
    })
  }
  return (
    <div className="grid gap-1.5">
      <Textarea
        {...props}
        ref={field}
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
      <div hidden={readOnly} className="flex items-center gap-2 text-xs text-subtle">
        <ImageButton size="icon-sm" choose={insert} disabled={disabled} />
        {uploading && <output>Uploading image…</output>}
        {error && (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        )}
      </div>
    </div>
  )
}
