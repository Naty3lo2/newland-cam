import { Camera, CloudUpload, Folder } from 'lucide-react'
import { appBuild } from '../buildId'
import { brand } from '../config/brand'
import { useApp, type TabId } from '../state/useApp'

const tabs: { id: TabId; label: string; icon: typeof Camera }[] = [
  { id: 'camera', label: 'Camera', icon: Camera },
  { id: 'jobs', label: 'Jobs', icon: Folder },
  { id: 'uploads', label: 'Uploads', icon: CloudUpload },
]

export function TabBar() {
  const { tab, setTab, uploads } = useApp()
  const waiting = uploads.filter((item) =>
    item.status === 'draft' || item.status === 'queued' || item.status === 'uploading' || item.status === 'failed',
  ).length
  return (
    <nav
      className="shrink-0 border-t border-[var(--nc-line)] bg-[var(--nc-bg)] px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
      aria-label="Primary"
    >
      <div className="grid grid-cols-3">
      {tabs.map((item) => {
        const active = tab === item.id
        const Icon = item.icon
        return (
          <button
            key={item.id}
            type="button"
            data-testid={`tab-${item.id}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => setTab(item.id)}
            className={`pressable flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium tracking-wide ${
              active ? 'text-[var(--nc-gold)]' : 'text-[var(--nc-muted)]'
            }`}
          >
            <span className="relative">
              <Icon size={22} strokeWidth={active ? 2.2 : 1.7} aria-hidden />
              {item.id === 'uploads' && waiting > 0 && (
                <span className="absolute -top-1.5 -right-2.5 grid min-w-[18px] place-items-center rounded-full bg-[var(--nc-gold)] px-1 text-[10px] font-bold text-[var(--nc-gold-ink)]">
                  {waiting > 99 ? '99+' : waiting}
                </span>
              )}
            </span>
            {item.label}
          </button>
        )
      })}
      </div>
      <p data-testid="build-id" className="pt-0.5 text-center text-[10px] tracking-wide text-[var(--nc-muted)]">
        {appBuild}
      </p>
      <span className="sr-only">{brand.appName}</span>
    </nav>
  )
}
