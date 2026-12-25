// Where a running upload belongs in a text, and the selected text that it replaces.
export type Place = { id: symbol; from: number; to: number }
// Replaces a part of the text by another one of the given length.
export type Change = { from: number; to: number; length: number }

function move({ id, from, to }: Place, change: Change, later: boolean): Place {
  const end = change.from + change.length
  const moved = change.length - (change.to - change.from)
  const point = (at: number) => ({ id, from: at, to: at })
  if (later && from === to && change.from === from && change.to === from) return point(end)
  if (change.from >= to) return { id, from, to }
  if (change.to <= from) return { id, from: from + moved, to: to + moved }
  // The selected text is gone.
  if (change.from <= from && change.to >= to) return point(later ? end : change.from)
  // Someone edited the selected text, so it stays and the upload goes behind it.
  return point(change.to > to ? change.from : to + moved)
}

// Keeps places correct when the text changes. With `done`, the change inserts the upload of that
// place. Uploads that were added later stay behind it.
export function movePlaces(places: readonly Place[], change: Change, done?: symbol) {
  const index = places.findIndex((place) => place.id === done)
  return places.map((place, i) => move(place, change, index >= 0 && i > index))
}
