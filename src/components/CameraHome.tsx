import { Camera, Check, ChevronDown, ChevronRight, Clock, Hammer, Images, MapPin, Mic, type LucideIcon } from 'lucide-react'
import { brand, type PickerTag } from '../config/brand'
import { formatDistance } from '../lib/geo'
import { useApp } from '../state/useApp'
import { Banner } from './Banner'

const tagIcons: Partial<Record<PickerTag, LucideIcon>> = {
  Before: Clock,
  Progress: Hammer,
  After: Check,
}

export function CameraHome() {
  const {
    activeJobsite,
    selectionSource,
    nearby,
    useNearby,
    geo,
    tag,
    toggleTag,
    takePhotos,
    dumpPhotos,
    openJobsites,
    openVoice,
    installHint,
    dismissInstall,
    connection,
  } = useApp()

  const agrees =
    geo.status === 'ready' &&
    activeJobsite != null &&
    nearby == null &&
    activeJobsite.latitude != null &&
    activeJobsite.longitude != null
  const kicker = activeJobsite && (selectionSource === 'gps' || agrees) ? 'Suggested jobsite' : 'Current jobsite'
  const title = activeJobsite
    ? activeJobsite.name
    : geo.status === 'locating'
      ? 'Finding this jobsite…'
      : 'Choose a project'
  const hint = activeJobsite
    ? 'Tap to change project'
    : geo.status === 'denied'
      ? 'Location is off. Tap to choose a project.'
      : geo.status === 'locating'
        ? 'Tap to add or select'
        : 'Select or add a jobsite'

  return (
    <div className="flex flex-col gap-2.5 pt-3 pb-4">
      <section
        className="rounded-[18px] border border-[var(--nc-line)] bg-[var(--nc-card)]"
        data-testid="jobsite-card"
      >
        <button type="button" className="flex min-h-11 w-full flex-col px-3.5 py-3 text-left" onClick={() => openJobsites(null)}>
          <div className="text-[11px] font-semibold tracking-[0.14em] text-[var(--nc-muted)] uppercase">{kicker}</div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <MapPin className="shrink-0 text-[var(--nc-gold)]" size={20} strokeWidth={1.75} aria-hidden />
            <div className="min-w-0 flex-1 truncate text-[17px] font-semibold leading-tight">{title}</div>
            <ChevronDown className="shrink-0 text-[var(--nc-muted)]" size={18} strokeWidth={1.75} aria-hidden />
          </div>
          <div className="mt-0.5 pl-[30px] text-[13px] leading-snug text-[var(--nc-muted)]">{hint}</div>
        </button>
        {nearby && (
          <div className="px-3.5 pb-3">
            <button
              type="button"
              data-testid="nearby-jobsite"
              onClick={useNearby}
              className="pressable min-h-11 w-full rounded-xl bg-[var(--nc-card-2)] px-3 py-2 text-left text-[13px] leading-snug text-[var(--nc-gold)]"
            >
              Nearby · {nearby.name} · {formatDistance(nearby.distanceMeters)} — Use this
            </button>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-2">
        <h2 className="text-[13px] font-medium text-[var(--nc-muted)]">Photo category · Optional</h2>
        <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Photo category">
          {brand.pickerTags.map((item) => {
            const selected = tag === item
            const Icon = tagIcons[item]
            return (
              <button
                key={item}
                type="button"
                data-testid={`tag-${item.toLowerCase()}`}
                aria-pressed={selected}
                onClick={() => toggleTag(item)}
                className={`pressable flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-[14px] px-1 text-[13px] font-medium ${
                  selected
                    ? 'bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]'
                    : 'bg-[var(--nc-card)] text-[var(--nc-text)]'
                }`}
              >
                {Icon ? (
                  <Icon
                    className={selected ? undefined : 'text-[var(--nc-gold)]'}
                    size={22}
                    strokeWidth={1.75}
                    aria-hidden
                  />
                ) : null}
                {item}
              </button>
            )
          })}
        </div>
        <p className="text-center text-[12px] leading-snug text-[var(--nc-muted)]">
          {tag ? `Saves to ${tag}` : `No category — saves to ${brand.defaultTag}`}
        </p>
      </div>

      <button
        type="button"
        data-testid="take-photos"
        onClick={takePhotos}
        className="pressable flex min-h-[104px] w-full flex-col items-center justify-center gap-1.5 rounded-[18px] bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]"
      >
        <Camera size={28} strokeWidth={1.75} aria-hidden />
        <span className="text-[20px] font-semibold tracking-tight">Take Photos</span>
      </button>

      <button
        type="button"
        data-testid="dump-photos"
        onClick={dumpPhotos}
        className="pressable flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-[18px] border border-[var(--nc-line)] bg-[var(--nc-card)] px-4 py-2.5"
      >
        <Images size={22} strokeWidth={1.75} aria-hidden />
        <span className="text-[16px] font-semibold tracking-tight">Upload Photos</span>
        <span className="text-[12px] leading-tight text-[var(--nc-muted)]">Select multiple from camera roll</span>
      </button>

      <button
        type="button"
        data-testid="voice-note"
        onClick={openVoice}
        className="pressable flex min-h-16 w-full items-center gap-3 rounded-[18px] border border-[var(--nc-line)] bg-[var(--nc-card)] px-3.5"
      >
        <Mic className="shrink-0 text-[var(--nc-gold)]" size={20} strokeWidth={1.75} aria-hidden />
        <span className="text-[16px] font-medium">Add voice note</span>
        <ChevronRight className="ml-auto shrink-0 text-[var(--nc-muted)]" size={18} strokeWidth={1.75} aria-hidden />
      </button>

      {connection ? (
        <div className="[&_[data-testid=connection-banner]]:mt-0">
          <Banner banner={connection} />
        </div>
      ) : (
        <p role="status" data-testid="drive-connected" className="text-center text-[13px] text-[var(--nc-muted)]">
          Connected to Google Drive
        </p>
      )}

      {installHint && (
        <div className="rounded-[18px] border border-[var(--nc-line)] bg-[var(--nc-card)] px-3.5 py-3 text-[13px] leading-snug text-[var(--nc-muted)]">
          <p className="text-[var(--nc-text)]">Add {brand.appName} to your Home Screen.</p>
          <p className="mt-1">In Safari, tap Share, then Add to Home Screen.</p>
          <button type="button" onClick={dismissInstall} className="mt-2 font-medium text-[var(--nc-gold)]">
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
