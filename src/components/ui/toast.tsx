import { Toast } from '@base-ui/react/toast'

export const toasts = Toast.createToastManager()

function ToastList() {
  const { toasts } = Toast.useToastManager()
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      // The default dialog role would make shortcuts wait for the toast to disappear.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="group"
      className="absolute inset-x-0 bottom-0 mx-auto w-fit max-w-full rounded-md bg-primary text-primary-foreground shadow-lg transition-opacity duration-150 data-ending-style:opacity-0 data-limited:opacity-0 data-starting-style:opacity-0 [&:not(:first-child)]:hidden"
    >
      <Toast.Content className="flex items-center gap-4 px-3.5 py-2.5 text-[13px]">
        <Toast.Title render={<p />} className="min-w-0 truncate" />
        <Toast.Action className="shrink-0 font-semibold underline underline-offset-2 focus-visible:outline-primary-foreground" />
      </Toast.Content>
    </Toast.Root>
  ))
}

export function Toaster() {
  return (
    <Toast.Provider toastManager={toasts} timeout={8000} limit={1}>
      <Toast.Portal>
        <Toast.Viewport className="fixed inset-x-4 bottom-[calc(84px+env(safe-area-inset-bottom))] z-60 mx-auto max-w-md md:bottom-6 [body:has(#selection-bar)_&]:bottom-[calc(136px+env(safe-area-inset-bottom))] md:[body:has(#selection-bar)_&]:bottom-20">
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}
