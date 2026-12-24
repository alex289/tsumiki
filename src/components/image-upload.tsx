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

// A text field for Markdown that takes images from the clipboard, by drag and drop or as files.
export function MarkdownTextarea(props: ComponentProps<typeof Textarea>) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { upload, uploading, error } = useImageUpload()
  const locked = props.readOnly || props.disabled
  useEffect(() => {
    // Keeps the form from being sent before the text contains the image.
    field.current?.setCustomValidity(uploading ? 'Wait until the image is uploaded.' : '')
  }, [uploading])
  async function insert(files: File[]) {
    const before = field.current!.value.slice(0, field.current!.selectionEnd)
    const text = await upload(files)
    const target = field.current
    if (!text || !target) return
    const at = target.value.startsWith(before) ? before.length : target.selectionEnd
    target.setRangeText(text, at, at, target.selectionEnd === at ? 'end' : 'preserve')
  }
  if (locked) return <Textarea {...props} />
  return (
    <div className="grid gap-1.5">
      <Textarea
        {...props}
        ref={field}
        onPaste={(event) => {
          const files = pastedImages(event.clipboardData)
          if (!files.length) return
          event.preventDefault()
          void insert(files)
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          const files = imageFiles(event.dataTransfer)
          if (!files.length) return
          event.preventDefault()
          void insert(files)
        }}
      />
      <div className="flex items-center gap-2 text-xs text-subtle">
        <ImageButton size="icon-sm" choose={insert} />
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
