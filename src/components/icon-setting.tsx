import { useRef, useState, type ReactNode } from 'react'
import { saveIcon } from '../lib/file-api'
import { iconSize, imageTypes } from '../lib/files'
import { Button } from './ui/button'

const svgType = 'image/svg+xml'

// Draws the middle square of an SVG in the size of an icon, so small ones stay sharp.
// Scripts do not run and nothing is loaded from other servers, because it is only used as an image.
async function drawSvg(source: File) {
  const svg = new DOMParser().parseFromString(await source.text(), svgType)
    .documentElement as unknown as SVGSVGElement
  if (!svg.viewBox.baseVal?.width)
    svg.setAttribute('viewBox', `0 0 ${svg.width.baseVal.value} ${svg.height.baseVal.value}`)
  const { width, height } = svg.viewBox.baseVal
  // Without a size, there is no way to know which part to show.
  if (!(width > 0 && height > 0)) throw new Error('Missing size.')
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice')
  for (const side of ['width', 'height']) {
    svg.style.removeProperty(side)
    svg.setAttribute(side, String(iconSize))
  }
  const image = new Image(iconSize, iconSize)
  image.src =
    `data:${svgType};charset=utf-8,` +
    encodeURIComponent(new XMLSerializer().serializeToString(svg))
  await image.decode()
  return createImageBitmap(image)
}

// Crops the middle of an image to a small square, so the server only stores what an icon needs.
async function squareIcon(source: File) {
  const read = source.type === svgType ? drawSvg(source) : createImageBitmap(source)
  const image = await read.catch(() => {
    throw new Error('Cannot read this image. Choose a PNG, JPEG, WebP, GIF or SVG image.')
  })
  const side = Math.min(image.width, image.height)
  const size = Math.min(side, iconSize)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  const left = (image.width - side) / 2
  const top = (image.height - side) / 2
  context.drawImage(image, left, top, side, side, 0, 0, size, size)
  image.close()
  // Browsers without a WebP encoder return PNG.
  const icon = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.9),
  )
  if (!icon) throw new Error('Could not prepare the icon.')
  return icon
}

export function IconSetting({
  label,
  workspaceId,
  projectId,
  icon,
  saved,
  children,
}: {
  label: string
  workspaceId: string
  projectId?: string
  icon: string | null
  saved: () => Promise<void>
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function save(source?: File) {
    setPending(true)
    setError('')
    try {
      const data = new FormData()
      data.set('workspaceId', workspaceId)
      if (projectId) data.set('projectId', projectId)
      if (source) data.set('file', await squareIcon(source))
      const result = await saveIcon({ data })
      if (result.error) throw new Error(result.error)
      await saved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the icon.')
    } finally {
      setPending(false)
    }
  }
  return (
    <fieldset className="grid min-w-0 gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex items-center gap-3">
        {children}
        <input
          ref={input}
          type="file"
          hidden
          aria-label={'Choose ' + label.toLowerCase()}
          accept={[...imageTypes, svgType].join()}
          onChange={(event) => {
            const source = event.target.files?.[0]
            // Choosing the same file again has to count as a change.
            event.target.value = ''
            if (source) void save(source)
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => input.current?.click()}
        >
          {icon ? 'Replace icon' : 'Upload icon'}
        </Button>
        {icon && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => save()}>
            Remove icon
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}
