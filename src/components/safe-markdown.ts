import { useEffect, useState } from 'react'

// Imported text can be written by a stranger, and some short inputs keep the parser busy for
// minutes. Below this length even the worst case is over quickly.
const instant = 2000
const parseLimit = 3000
const loadLimit = 30000

let ready: Promise<Worker> | undefined
function answer(worker: Worker, limit: number) {
  return new Promise<boolean>((resolve) => {
    const done = (value: boolean) => {
      window.clearTimeout(timer)
      resolve(value)
    }
    const timer = window.setTimeout(done, limit, false)
    worker.onmessage = () => done(true)
    // Nested blocks can exhaust the stack.
    worker.onerror = () => done(false)
  })
}
// Downloading the worker may take a while and says nothing about the text.
async function load() {
  for (let delay = 2000; ; delay = Math.min(delay * 2, 60000)) {
    // Vite only bundles the worker when the URL is written inside this call.
    const worker = new Worker(new URL('../lib/markdown-worker.ts', import.meta.url), {
      type: 'module',
    })
    if (await answer(worker, loadLimit)) return worker
    worker.terminate()
    await new Promise((resolve) => window.setTimeout(resolve, delay))
  }
}

let queue: Promise<unknown> = Promise.resolve()
function check(text: string, cancelled: () => boolean) {
  const result = queue.then(async () => {
    if (cancelled()) return false
    const worker = await (ready ??= load())
    if (cancelled()) return false
    const finished = answer(worker, parseLimit)
    worker.postMessage(text)
    if (await finished) return true
    worker.terminate()
    ready = undefined
    return false
  })
  queue = result.catch(() => {})
  return result
}

// Whether the text can be parsed on this page. Undefined while that is being found out.
export function useSafeMarkdown(text: string) {
  const [checked, setChecked] = useState<{ text: string; safe: boolean }>()
  const short = text.length <= instant
  useEffect(() => {
    if (short) return
    let cancelled = false
    check(text, () => cancelled)
      .catch(() => false)
      .then((safe) => {
        if (!cancelled) setChecked({ text, safe })
      })
    return () => {
      cancelled = true
    }
  }, [text, short])
  if (short) return true
  return checked?.text === text ? checked.safe : undefined
}
