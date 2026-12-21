import { useEffect, useState } from 'react'
export function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    function tick() {
      setNow(new Date())
      timer = window.setTimeout(tick, 60000 - (Date.now() % 60000))
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [])
  return now
}
