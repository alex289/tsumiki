import { StateEffect, StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { movePlaces, type Change, type Place } from '../lib/places'
import { imageFiles, pastedImages } from './image-upload'

type Upload = (files: File[]) => Promise<string>
const begin = StateEffect.define<Place>()
const end = StateEffect.define<symbol>()
// The places of running uploads move along while people keep typing.
const places = StateField.define<readonly Place[]>({
  create: () => [],
  update(value, tr) {
    const done = tr.effects.find((effect) => effect.is(end))?.value
    const changes: Change[] = []
    tr.changes.iterChanges((from, to, _, __, text) =>
      changes.unshift({ from, to, length: text.length }),
    )
    // From the end to the start, so that no change moves the next one.
    let next = changes.reduce((list, change) => movePlaces(list, change, done), value)
    if (done) next = next.filter((place) => place.id !== done)
    for (const effect of tr.effects) if (effect.is(begin)) next = [...next, effect.value]
    return next
  },
})

// Returns whether the document now contains all images. Without a position, they replace the
// selected text or go to the cursor.
export async function insertImages(
  view: EditorView,
  files: File[],
  upload: Upload,
  position?: number,
) {
  const id = Symbol()
  const { from, to } = view.state.selection.main
  view.dispatch({ effects: begin.of({ id, from: position ?? from, to: position ?? to }) })
  const text = await upload(files)
  const place = view.state.field(places).find((p) => p.id === id)
  if (!place) return false
  const { main } = view.state.selection
  // The cursor continues behind the image, unless it moved away in the meantime.
  const waiting = main.to === place.to && (main.empty || main.from === place.from)
  view.dispatch({
    effects: end.of(id),
    changes: text ? { from: place.from, to: place.to, insert: text } : undefined,
    selection: text && waiting ? { anchor: place.from + text.length } : undefined,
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
        insert(view, files, view.posAtCoords({ x: event.clientX, y: event.clientY }, false))
        return true
      },
    }),
  ]
}
