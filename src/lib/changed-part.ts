// The smallest single replacement that turns one text into another. Replacing the whole text would
// lose the cursor and every other position in an editor.
export function changedPart(before: string, text: string) {
  // Editors count every line break as one character.
  const after = text.replace(/\r\n?/g, '\n')
  if (before === after) return
  const shorter = Math.min(before.length, after.length)
  let from = 0
  while (from < shorter && before[from] === after[from]) from++
  let same = 0
  while (
    same < shorter - from &&
    before[before.length - 1 - same] === after[after.length - 1 - same]
  )
    same++
  return { from, to: before.length - same, insert: after.slice(from, after.length - same) }
}
