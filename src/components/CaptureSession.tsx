import { brand } from '../config/brand'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'
import { Thumb } from './Thumb'

export function CaptureSession() {
  const { uploads, reviewIds, previewUrls, activeJobsite, tag, takePhotos, sendDrafts, discardDrafts, closeOverlay, auth } =
    useApp()
  const photos = reviewIds
    .map((id) => uploads.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => item != null)
  const latest = photos[photos.length - 1]
  const connected = auth.status === 'signed_in'
  const count = photos.length

  return (
    <Sheet
      title={count === 1 ? '1 photo' : `${count} photos`}
      onBack={closeOverlay}
      footer={
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={takePhotos}
            className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)]"
          >
            Take another
          </button>
          <button
            type="button"
            data-testid="send-capture"
            disabled={count === 0 || !activeJobsite}
            onClick={() => void sendDrafts(photos.map((item) => item.id))}
            className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-card)] text-[16px] font-semibold disabled:opacity-50"
          >
            {connected ? `Send ${count} to Drive` : `Keep ${count} on this phone`}
          </button>
        </div>
      }
    >
      <p className="text-[14px] text-[var(--nc-muted)]">
        {activeJobsite ? activeJobsite.name : 'No jobsite'} · {tag ?? brand.defaultTag}
      </p>
      {latest && (
        <div className="mt-3 overflow-hidden rounded-[20px] bg-[var(--nc-card)]">
          <div className="aspect-[4/3]">
            <Thumb src={previewUrls[latest.id]} alt="Latest jobsite photo" />
          </div>
        </div>
      )}
      {photos.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {photos.map((photo) => (
            <div key={photo.id} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl">
              <Thumb src={previewUrls[photo.id]} alt="" />
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 text-[13px] leading-snug text-[var(--nc-muted)]">
        {connected
          ? 'Original files are queued for the jobsite folder. They are not made public.'
          : 'These stay on this phone. They will not be marked sent until Google Drive is connected.'}
      </p>
      {count > 0 && (
        <button
          type="button"
          onClick={() => void discardDrafts(photos.map((item) => item.id))}
          className="mt-4 text-[14px] font-medium text-[var(--nc-danger)]"
        >
          Remove from this phone
        </button>
      )}
    </Sheet>
  )
}
