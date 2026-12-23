import { useRouter } from '@tanstack/react-router'
import { Button } from './ui/button'
import mark from '../../docs/brand/tsumiki-app-icon.svg'

export function ErrorPage({ missing = false }: { missing?: boolean }) {
  const router = useRouter()
  return (
    <section className="mx-auto max-w-md px-6 pt-[18vh] text-center">
      <img src={mark} width={44} height={44} alt="Tsumiki" className="mx-auto mb-4" />
      <h1 className="text-2xl font-semibold tracking-tight">
        {missing ? 'Page not found' : 'Could not load this page'}
      </h1>
      <p className="mt-2 mb-6 text-subtle">
        {missing
          ? 'Check the address or return to your work.'
          : 'Check your connection and try again. If this keeps happening, contact your instance administrator.'}
      </p>
      <div className="flex items-center justify-center gap-4">
        {!missing && <Button onClick={() => router.invalidate()}>Try again</Button>}
        <a href="/" className="font-medium underline underline-offset-4">
          Back to My work
        </a>
      </div>
    </section>
  )
}
