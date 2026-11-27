import type { ConnectionBanner } from '../lib/connection'
import { useApp } from '../state/useApp'

export function Banner({ banner }: { banner: ConnectionBanner }) {
  const { signIn, auth } = useApp()
  const tone =
    banner.tone === 'danger'
      ? 'border-[var(--nc-danger)] text-[var(--nc-text)]'
      : 'border-[var(--nc-gold)] text-[var(--nc-text)]'
  return (
    <div
      data-testid="connection-banner"
      className={`mt-3 rounded-2xl border bg-[var(--nc-card)] px-3.5 py-3 ${tone}`}
      role="status"
    >
      <p className="text-[14px] font-semibold leading-snug">{banner.title}</p>
      <p className="mt-1 text-[13px] leading-snug text-[var(--nc-muted)]">{banner.body}</p>
      {banner.action && (
        <button
          type="button"
          data-testid="connect-drive"
          onClick={() => void signIn(auth.status === 'missing_scope' ? 'consent' : 'select_account')}
          className="pressable mt-3 min-h-11 rounded-xl bg-[var(--nc-gold)] px-4 text-[15px] font-semibold text-[var(--nc-gold-ink)]"
        >
          {banner.action === 'reconnect' ? 'Reconnect Google Drive' : 'Connect Google Drive'}
        </button>
      )}
    </div>
  )
}
