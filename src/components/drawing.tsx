import './drawing-assets'
import { useRef, useState } from 'react'
import {
  Excalidraw,
  getSceneVersion,
  serializeAsJSON,
  exportToSvg,
  restore,
} from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { useDarkMode } from './diagram'
import { Button } from './ui/button'

export async function previewScene(scene: string) {
  const { elements, files, appState } = restore(JSON.parse(scene), null, null)
  if (!elements.length)
    return '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160"></svg>'
  const svg = await exportToSvg({
    elements,
    files,
    appState: { ...appState, exportBackground: false, exportWithDarkMode: false },
  })
  return svg.outerHTML
}
export default function Drawing({
  scene,
  save,
  changed,
}: {
  scene?: string
  changed: (value: boolean) => void
  save: (drawing: { scene: string; svg: string }) => Promise<void>
}) {
  const dark = useDarkMode()
  const [api, ready] = useState<ExcalidrawImperativeAPI>()
  const [initial] = useState(() => (scene ? { ...JSON.parse(scene), scrollToContent: true } : null))
  const baseline = useRef<number | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      <Button
        className="absolute top-3 right-4"
        disabled={!api || busy}
        onClick={async () => {
          if (!api) return
          setBusy(true)
          try {
            const scene = serializeAsJSON(
              api.getSceneElements(),
              api.getAppState(),
              api.getFiles(),
              'local',
            )
            await save({ scene, svg: await previewScene(scene) })
          } catch {
            setError('Could not generate the sketch preview.')
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Saving…' : 'Save sketch'}
      </Button>
      {error && <p role="alert">{error}</p>}
      <div className="min-h-0 flex-1">
        <Excalidraw
          theme={dark ? 'dark' : 'light'}
          initialData={initial}
          excalidrawAPI={ready}
          onChange={(elements, appState) => {
            if (appState.isLoading) return
            const version = getSceneVersion(elements)
            baseline.current ??= version
            changed(version !== baseline.current)
          }}
          validateEmbeddable={false}
          onLinkOpen={(_, event) => event.preventDefault()}
          UIOptions={{ canvasActions: { saveToActiveFile: false } }}
        />
      </div>
    </>
  )
}
