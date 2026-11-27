import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'

export function Sheet({
  title,
  onBack,
  children,
  footer,
}: {
  title: string
  onBack: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="absolute inset-0 z-30 flex h-full min-h-0 flex-col overflow-hidden bg-[var(--nc-bg)]">
      <div className="flex shrink-0 items-center gap-1 px-2 pt-[max(10px,env(safe-area-inset-top))] pb-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="pressable grid h-11 w-11 place-items-center rounded-full text-[var(--nc-text)]"
        >
          <ArrowLeft size={22} />
        </button>
        <h2 className="text-[20px] font-semibold tracking-tight">{title}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-[18px] pt-1 pb-6">{children}</div>
      {footer && (
        <div className="shrink-0 border-t border-[var(--nc-line)] bg-[var(--nc-bg)] px-[18px] pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {footer}
        </div>
      )}
    </div>
  )
}
