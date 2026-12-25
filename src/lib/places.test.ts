import { expect, test } from 'vitest'
import { movePlaces, type Change, type Place } from './places'

const [a, b] = [Symbol('a'), Symbol('b')]
// Finishes uploads in the given order, after some edits.
function run(text: string, places: Place[], edits: [Change, string][], order: symbol[]) {
  const apply = (change: Change, insert: string, done?: symbol) => {
    text = text.slice(0, change.from) + insert + text.slice(change.to)
    places = movePlaces(places, change, done)
  }
  for (const [change, insert] of edits) apply(change, insert)
  for (const id of order) {
    const { from, to } = places.find((place) => place.id === id)!
    const name = id.description!.toUpperCase()
    apply({ from, to, length: name.length }, name, id)
    places = places.filter((place) => place.id !== id)
  }
  return text
}
const edit = (from: number, to: number, insert: string): [Change, string] => [
  { from, to, length: insert.length },
  insert,
]

test('uploads keep the order in which they were added', () => {
  const selected = { from: 4, to: 7 }
  const cursor = { from: 7, to: 7 }
  for (const order of [
    [a, b],
    [b, a],
  ]) {
    const both = (place: typeof cursor) => [
      { id: a, ...place },
      { id: b, ...place },
    ]
    expect(run('the old one', both(selected), [], order)).toBe('the AB one')
    expect(run('the old one', both(cursor), [], order)).toBe('the oldAB one')
    expect(run('the old one', both(selected), [edit(0, 0, 'In ')], order)).toBe('In the AB one')
    expect(run('the old one', both(selected), [edit(4, 7, 'new')], order)).toBe('the ABnew one')
  }
})

test('uploads only replace the text that was selected', () => {
  const upload = (from: number, to: number, ...edits: [Change, string][]) =>
    run('the old one', [{ id: a, from, to }], edits, [a])
  expect(upload(4, 7)).toBe('the A one')
  expect(upload(4, 7, edit(4, 4, 'x'), edit(8, 8, 'y'))).toBe('the xAy one')
  // Edited text stays.
  expect(upload(4, 7, edit(5, 5, 'x'))).toBe('the oxldA one')
  expect(upload(4, 7, edit(6, 9, ''))).toBe('the olAne')
  expect(upload(4, 7, edit(2, 5, ''))).toBe('thldA one')
  expect(upload(7, 7, edit(7, 7, ' more'))).toBe('the oldA more one')
  expect(upload(7, 7, edit(0, 11, ''))).toBe('A')
})
