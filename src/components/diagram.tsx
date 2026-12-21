import { useEffect, useState } from 'react'
import { Button } from './ui/button'

export function useDarkMode() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    const update = () => setDark(root.classList.contains('dark'))
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return dark
}

export function Diagram({ source }: { source: string }) {
  const dark = useDarkMode()
  const [showCode, setCode] = useState(false)
  const [image, setImage] = useState<string | null>()
  useEffect(() => {
    let active = true
    async function render() {
      const { createMermaid } = await import('mermaid')
      if (!active) return
      const engine = createMermaid()
      engine.initialize({
        securityLevel: 'strict',
        startOnLoad: false,
        theme: dark ? 'dark' : 'default',
      })
      const { svg } = await engine.render('diagram', source)
      // Keep SVG documents isolated from the application DOM.
      if (active) setImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    }
    void render().catch(() => {
      if (active) setImage(null)
    })
    return () => {
      active = false
    }
  }, [source, dark])
  return (
    <figure className="grid gap-3 rounded-xl border p-4">
      <figcaption className="flex items-center justify-between font-mono text-xs text-subtle">
        mermaid
        {image && (
          <Button
            size="xs"
            variant="outline"
            className="font-sans"
            onClick={() => setCode(!showCode)}
          >
            {showCode ? 'Diagram' : 'Source'}
          </Button>
        )}
      </figcaption>
      {image === null && (
        <p role="alert" className="text-sm text-destructive">
          Could not render this Mermaid diagram. Check the source.
        </p>
      )}
      {showCode || image === null ? (
        <pre>
          <code>{source}</code>
        </pre>
      ) : image ? (
        <img className="mx-auto max-w-full" alt="Mermaid diagram" src={image} />
      ) : (
        <output>Rendering diagram…</output>
      )}
    </figure>
  )
}
