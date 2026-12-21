import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-30 bg-black/35" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-40 w-[min(34rem,94vw)] max-h-[90dvh] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border bg-popover shadow-lg">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <Dialog.Title className="font-semibold text-base">{title}</Dialog.Title>
            <Dialog.Close className="rounded-md p-1 hover:bg-muted" aria-label="Close">
              <X size={16} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export const fieldClass = 'w-full h-9 rounded-md border bg-background px-2 text-sm'
