import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Tsumiki</h1>
    </main>
  )
}
