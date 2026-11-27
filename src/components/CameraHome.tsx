import { Camera, ChevronDown, Images, MapPin, Mic } from 'lucide-react'
import { brand } from '../config/brand'
import { formatDistance } from '../lib/geo'
import { useApp } from '../state/useApp'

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
  } = useApp()

  const agrees =
    geo.status === 'ready' &&
    activeJobsite != null &&
    nearby == null &&
    activeJobsite.latitude != null &&
    activeJobsite.longitude != null
  const kicker = !activeJobsite
    ? 'Suggested jobsite'
    : selectionSource === 'gps' || agrees
      ? 'Suggested jobsite'
      : 'Current jobsite'
  const title = activeJobsite
    ? activeJobsite.name
    : geo.status === 'locating'
      ? 'Finding this jobsite…'
      : 'Choose a project'
  const hint = activeJobsite
    ? 'Tap to change project'
    : geo.status === 'denied'
      ? 'Location is off. Tap to choose a project.'
      : 'Tap to add or select'

  return (
    <div className="flex flex-col pb-5">
      <header className="pt-7 text-center">
        <Camera className="mx-auto text-[var(--nc-gold)]" size={34} strokeWidth={1.6} aria-hidden />
        <h1 className="mt-2.5 text-[22px] leading-none font-bold tracking-[0.16em]">{brand.appNameShort}</h1>
        <p className="mt-2 text-[11px] font-medium tracking-[0.26em] text-[var(--nc-muted)]">{brand.subtitle}</p>
      </header>

      <div className="mt-6 flex flex-col gap-3">
        <section
          className="rounded-[22px] border border-[color:color-mix(in_srgb,var(--nc-sage)_32%,var(--nc-line))] bg-[var(--nc-card)] px-4 py-3.5"
          data-testid="jobsite-card"
        >
          <button type="button" className="w-full text-left" onClick={() => openJobsites(null)}>
            <div className="text-[13px] font-medium text-[var(--nc-sage)]">{kicker}</div>
            <div className="mt-1.5 flex items-center gap-2.5">
              <MapPin className="shrink-0 text-[var(--nc-gold)]" size={22} strokeWidth={1.8} aria-hidden />
              <div className="min-w-0 flex-1 truncate text-[18px] font-semibold leading-tight">{title}</div>
              <ChevronDown className="shrink-0 text-[var(--nc-muted)]" size={20} aria-hidden />
            </div>
            <div className="mt-1 pl-8 text-[13px] text-[var(--nc-muted)]">{hint}</div>
          </button>
          {nearby && (
            <button
              type="button"
              data-testid="nearby-jobsite"
              onClick={useNearby}
              className="pressable mt-3 min-h-11 w-full rounded-xl bg-[var(--nc-card-2)] px-3 py-2 text-left text-[13px] leading-snug text-[var(--nc-gold)]"
            >
              Nearby · {nearby.name} · {formatDistance(nearby.distanceMeters)} — Use this
            </button>
          )}
        </section>

        <button
          type="button"
          data-testid="take-photos"
          onClick={takePhotos}
          className="pressable flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-[20px] bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]"
        >
          <Camera size={30} strokeWidth={1.7} aria-hidden />
          <span className="text-[22px] font-semibold tracking-tight">Take Photos</span>
        </button>

        <button
          type="button"
          data-testid="dump-photos"
          onClick={dumpPhotos}
          className="pressable flex min-h-[112px] flex-col items-center justify-center gap-1 rounded-[20px] border border-[var(--nc-line)] bg-[var(--nc-card)]"
        >
          <Images size={30} strokeWidth={1.7} aria-hidden />
          <span className="text-[22px] font-semibold tracking-tight">Dump Photos</span>
          <span className="text-[14px] text-[var(--nc-muted)]">Select multiple from camera roll</span>
        </button>

        <div className="mt-1 grid grid-cols-3 gap-2.5" role="group" aria-label="Photo tag">
          {brand.pickerTags.map((item) => {
            const selected = tag === item
            return (
              <button
                key={item}
                type="button"
                data-testid={`tag-${item.toLowerCase()}`}
                aria-pressed={selected}
                onClick={() => toggleTag(item)}
                className={`pressable min-h-12 rounded-[14px] text-[15px] font-medium ${
                  selected ? 'bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]' : 'bg-[var(--nc-card)] text-[var(--nc-text)]'
                }`}
              >
                {item}
              </button>
            )
          })}
        </div>
        <p className="text-center text-[13px] text-[var(--nc-muted)]">
          {tag ? `Saves to ${tag}` : 'No tag selected — saves to Uncategorized'}
        </p>

        <button
          type="button"
          data-testid="voice-note"
          onClick={openVoice}
          className="pressable flex min-h-16 items-center gap-3 rounded-[18px] border border-[var(--nc-line)] px-4"
        >
          <Mic className="text-[var(--nc-gold)]" size={20} aria-hidden />
          <span className="text-[16px] font-medium">Add voice note</span>
          <span className="ml-auto text-[13px] text-[var(--nc-muted)]">Optional</span>
        </button>

        {installHint && (
          <div className="rounded-2xl bg-[var(--nc-card)] px-3.5 py-3 text-[13px] leading-snug text-[var(--nc-muted)]">
            <p className="text-[var(--nc-text)]">Add {brand.appName} to your Home Screen.</p>
            <p className="mt-1">In Safari, tap Share, then Add to Home Screen.</p>
            <button type="button" onClick={dismissInstall} className="mt-2 font-medium text-[var(--nc-gold)]">
              Dismiss
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
