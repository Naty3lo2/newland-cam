import { brand, resolveTag } from '../config/brand'
import { formatDistance } from '../lib/geo'
import type { UploadMeta } from '../types'
import { useApp } from '../state/useApp'
import { Thumb } from './Thumb'
import { Sheet } from './Sheet'

export function DumpReview() {
  const { uploads, reviewIds, previewUrls, auth, updatePhotos, sendDrafts, discardDrafts, beginAssign, closeOverlay } =
    useApp()
  const photos = reviewIds
    .map((id) => uploads.find((item) => item.id === id))
    .filter((item): item is UploadMeta => item != null)
  const groups = new Map<string, UploadMeta[]>()
  for (const photo of photos) {
    const key = photo.jobsiteId ?? 'none'
    const list = groups.get(key) ?? []
    list.push(photo)
    groups.set(key, list)
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => {
    if (a === 'none') return -1
    if (b === 'none') return 1
    return 0
  })
  const missing = photos.filter((photo) => !photo.jobsiteId).length
  const connected = auth.status === 'signed_in'

  return (
    <Sheet
      title="Review photos"
      onBack={closeOverlay}
      footer={
        <div>
          <p className="mb-2 text-[12px] leading-snug text-[var(--nc-muted)]">
            Camera-roll originals stay in Photos. Removing a photo here only deletes Newland Cam’s copy.
          </p>
          <button
            type="button"
            data-testid="send-dump"
            disabled={photos.length === 0 || missing > 0}
            onClick={() => void sendDrafts(photos.map((photo) => photo.id))}
            className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)] disabled:opacity-50"
          >
            {missing > 0
              ? `Choose a jobsite for ${missing}`
              : connected
                ? `Send ${photos.length} to Drive`
                : `Keep ${photos.length} on this phone`}
          </button>
        </div>
      }
    >
      <p className="text-[14px] leading-snug text-[var(--nc-muted)]" data-testid="dump-summary">
        {missing > 0
          ? `${missing} photo${missing === 1 ? '' : 's'} still need${missing === 1 ? 's' : ''} a jobsite. Current GPS was not used for older photos.`
          : connected
            ? 'Each photo keeps its own location match. Nothing is made public.'
            : 'They stay on this phone and are not marked sent until Google Drive is connected.'}
      </p>
      <div className="mt-4 flex flex-col gap-4">
        {ordered.map(([key, items]) => {
          const sample = items[0]
          if (!sample) return null
          const title = sample.jobsiteName ?? 'Needs a jobsite'
          return (
            <section key={key} className="rounded-[20px] bg-[var(--nc-card)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[16px] font-semibold">{title}</h3>
                  <p className="mt-0.5 text-[13px] leading-snug text-[var(--nc-muted)]">{groupHint(sample)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => beginAssign(items.map((item) => item.id))}
                  className="shrink-0 text-[14px] font-medium text-[var(--nc-gold)]"
                >
                  Change
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {brand.pickerTags.map((item) => {
                  const selected = items.every((photo) => photo.tag === item)
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => void updatePhotos(items.map((photo) => photo.id), { tag: item })}
                      className={`min-h-10 rounded-xl text-[13px] font-medium ${
                        selected ? 'bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]' : 'bg-[var(--nc-card-2)]'
                      }`}
                    >
                      {item}
                    </button>
                  )
                })}
              </div>
              <p className="mt-1 text-[12px] text-[var(--nc-muted)]">
                {resolveTag(sample.tag) === brand.defaultTag
                  ? `Untagged photos save to ${brand.defaultTag}.`
                  : `Saves to ${resolveTag(sample.tag)}`}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {items.map((photo) => (
                  <div key={photo.id} className="aspect-square overflow-hidden rounded-xl">
                    <Thumb src={previewUrls[photo.id]} alt={`${photo.jobsiteName ?? 'Unassigned'} photo`} />
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
      {photos.length > 0 && (
        <button
          type="button"
          onClick={() => void discardDrafts(photos.map((photo) => photo.id))}
          className="mt-4 mb-2 text-[14px] font-medium text-[var(--nc-danger)]"
        >
          Remove from this phone
        </button>
      )}
    </Sheet>
  )
}

function groupHint(photo: UploadMeta): string {
  if (photo.suggestionSource === 'exif' && photo.distanceMeters != null) {
    return `From the photo's location · ${formatDistance(photo.distanceMeters)}`
  }
  return photo.hint
}
