import { LocateFixed } from 'lucide-react'
import { useState } from 'react'
import { reverseGeocode } from '../lib/geocode'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

export function JobsiteForm() {
  const { editJobsite, saveJobsite, removeJobsite, closeOverlay, uploads } = useApp()
  const [name, setName] = useState(editJobsite?.name ?? '')
  const [address, setAddress] = useState(editJobsite?.address ?? '')
  const [latitude, setLatitude] = useState<number | null>(editJobsite?.latitude ?? null)
  const [longitude, setLongitude] = useState<number | null>(editJobsite?.longitude ?? null)
  const [pinning, setPinning] = useState(false)
  const [pinError, setPinError] = useState('')

  function pinHere() {
    if (!navigator.geolocation) {
      setPinError('Location is not available in this browser.')
      return
    }
    setPinning(true)
    setPinError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextLat = position.coords.latitude
        const nextLng = position.coords.longitude
        setLatitude(nextLat)
        setLongitude(nextLng)
        void reverseGeocode(nextLat, nextLng).then((label) => {
          if (label) setAddress((current) => current.trim() || label)
        })
        setPinning(false)
      },
      () => {
        setPinning(false)
        setPinError('Location permission was blocked. You can still type the address.')
      },
      { enableHighAccuracy: true, timeout: 12_000 },
    )
  }

  const canRemove =
    editJobsite != null &&
    !editJobsite.driveFolderId &&
    !uploads.some(
      (item) =>
        item.jobsiteId === editJobsite.id && item.status !== 'done' && item.status !== 'duplicate',
    )

  return (
    <Sheet
      title={editJobsite ? 'Edit jobsite' : 'New jobsite'}
      onBack={closeOverlay}
      footer={
        <button
          type="button"
          data-testid="save-jobsite"
          onClick={() => saveJobsite({ id: editJobsite?.id ?? null, name, address, latitude, longitude })}
          className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)]"
        >
          Save jobsite
        </button>
      }
    >
      <label className="block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-name">
        Project name
      </label>
      <input
        id="jobsite-name"
        data-testid="jobsite-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
        autoCapitalize="words"
        placeholder="Project name"
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-address">
        Address, optional
      </label>
      <input
        id="jobsite-address"
        data-testid="jobsite-address"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        autoComplete="street-address"
        placeholder="Street, city"
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
      <button
        type="button"
        onClick={pinHere}
        disabled={pinning}
        className="pressable mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[var(--nc-line)] text-[15px] font-medium"
      >
        <LocateFixed size={18} className="text-[var(--nc-gold)]" aria-hidden />
        {pinning ? 'Finding you…' : latitude != null ? 'Update pin to where I’m standing' : 'Pin where I’m standing'}
      </button>
      {latitude != null && longitude != null && (
        <p className="mt-2 text-[13px] text-[var(--nc-muted)]">
          Pinned at {latitude.toFixed(5)}, {longitude.toFixed(5)}. Suggestions use this pin, not a photo’s old location.
        </p>
      )}
      {pinError && <p className="mt-2 text-[13px] text-[var(--nc-danger)]">{pinError}</p>}
      {editJobsite?.driveFolderName && (
        <p className="mt-4 text-[13px] leading-snug text-[var(--nc-muted)]">
          Drive folder: {editJobsite.driveFolderName}. Renaming the label on this phone does not rename that folder.
        </p>
      )}
      {canRemove && editJobsite && (
        <button
          type="button"
          onClick={() => removeJobsite(editJobsite.id)}
          className="mt-6 text-[14px] font-medium text-[var(--nc-danger)]"
        >
          Remove from this phone
        </button>
      )}
    </Sheet>
  )
}
