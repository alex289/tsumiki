import { StateEffect, StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { imageFiles, pastedImages } from './image-upload'

type Upload = (files: File[]) => Promise<string>
type Place = { id: symbol; at: number }
const begin = StateEffect.define<Place>()
const end = StateEffect.define<symbol>()
// Where running uploads belong. The places move along while people keep typing.
const places = StateField.define<Place[]>({
  create: () => [],
  update(value, tr) {
    // An image pushes back the ones that were added later at the same place.
    const done = value.findIndex(({ id }) => tr.effects.some((e) => e.is(end) && e.value === id))
    let next = value.map(({ id, at }, i) => ({
      id,
      at: tr.changes.mapPos(at, done >= 0 && i > done ? 1 : -1),
    }))
    for (const effect of tr.effects) {
      if (effect.is(begin)) next = [...next, effect.value]
      if (effect.is(end)) next = next.filter((place) => place.id !== effect.value)
    }
    return next
  },
})

// Returns whether the document now contains all images. Without a position, they go to the cursor and
// replace the selected text.
export async function insertImages(
  view: EditorView,
  files: File[],
  upload: Upload,
  position?: number,
) {
  const id = Symbol()
  view.dispatch({ effects: begin.of({ id, at: position ?? view.state.selection.main.to }) })
  const text = await upload(files)
  const place = view.state.field(places).find((p) => p.id === id)
  if (!place) return false
  const { from, to } = view.state.selection.main
  // The cursor or the selection is still where the upload began.
  const waiting = !!text && to === place.at && (from === to || position === undefined)
  const start = waiting ? from : place.at
  view.dispatch({
    effects: end.of(id),
    changes: { from: start, to: place.at, insert: text },
    selection: waiting ? { anchor: start + text.length } : undefined,
  })
  // One line per image that was uploaded.
  return !!text && text.split('\n').length === files.length
}

type Insert = (view: EditorView, files: File[], position?: number) => void
export function imageInput(insert: Insert) {
  return [
    places,
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = pastedImages(event.clipboardData)
        if (!files.length) return false
        insert(view, files)
        return true
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer)
        if (!files.length) return false
        const position = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined
        insert(view, files, position)
        return true
      },
    }),
  ]
}
