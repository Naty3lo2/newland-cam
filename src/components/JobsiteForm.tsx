import { LocateFixed } from 'lucide-react'
import { useState } from 'react'
import { reverseGeocode } from '../lib/geocode'
import {
  JOB_TYPES,
  buildJobName,
  currentJobMonth,
  findSimilarJob,
  parseJobName,
  type JobType,
} from '../lib/jobName'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

export function JobsiteForm() {
  const { editJobsite, jobsites, saveJobsite, removeJobsite, closeOverlay, uploads } = useApp()
  const parsed = editJobsite ? parseJobName(editJobsite.name) : null
  const [month, setMonth] = useState(() => parsed?.month ?? currentJobMonth(new Date()))
  const [client, setClient] = useState(parsed?.client ?? '')
  const [street, setStreet] = useState(parsed?.street ?? '')
  const [jobType, setJobType] = useState<JobType>(parsed?.type ?? 'Remodel')
  const [address, setAddress] = useState(editJobsite?.address ?? (parsed ? '' : ''))
  const [latitude, setLatitude] = useState<number | null>(editJobsite?.latitude ?? null)
  const [longitude, setLongitude] = useState<number | null>(editJobsite?.longitude ?? null)
  const [pinning, setPinning] = useState(false)
  const [pinError, setPinError] = useState('')
  const [similarName, setSimilarName] = useState<string | null>(null)

  const built = client.trim() && street.trim() ? buildJobName({ month, client, street, type: jobType }) : ''
  const legacyName = editJobsite && !parsed ? editJobsite.name : ''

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

  function save(force: boolean) {
    const name = built || legacyName
    if (!name.trim()) return
    if (built) {
      const similar = findSimilarJob(built, jobsites, editJobsite?.id ?? null)
      if (similar?.exact) return
      if (similar && !force) {
        setSimilarName(similar.name)
        return
      }
    }
    void saveJobsite({
      id: editJobsite?.id ?? null,
      name,
      address: address.trim() || street.trim(),
      latitude,
      longitude,
    })
  }

  const exact = built ? findSimilarJob(built, jobsites, editJobsite?.id ?? null) : null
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
          disabled={!built && !legacyName}
          onClick={() => save(Boolean(similarName))}
          className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)] disabled:opacity-50"
        >
          {similarName ? 'Save anyway' : 'Save jobsite'}
        </button>
      }
    >
      <label className="block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-month">
        Month
      </label>
      <input
        id="jobsite-month"
        data-testid="jobsite-month"
        type="month"
        value={month}
        onChange={(event) => {
          setMonth(event.target.value)
          setSimilarName(null)
        }}
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none focus:border-[var(--nc-gold)]"
      />
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-client">
        Client last name
      </label>
      <input
        id="jobsite-client"
        data-testid="jobsite-client"
        value={client}
        onChange={(event) => {
          setClient(event.target.value)
          setSimilarName(null)
        }}
        autoComplete="off"
        autoCapitalize="words"
        placeholder="Bodkin"
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-street">
        Street address
      </label>
      <input
        id="jobsite-street"
        data-testid="jobsite-street"
        value={street}
        onChange={(event) => {
          setStreet(event.target.value)
          setSimilarName(null)
        }}
        autoComplete="street-address"
        placeholder="616 Sunset Dr"
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-type">
        Type
      </label>
      <select
        id="jobsite-type"
        data-testid="jobsite-type"
        value={jobType}
        onChange={(event) => {
          const next = event.target.value
          if (JOB_TYPES.includes(next as JobType)) setJobType(next as JobType)
          setSimilarName(null)
        }}
        className="mt-1.5 w-full rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none focus:border-[var(--nc-gold)]"
      >
        {JOB_TYPES.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
      <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]" data-testid="jobsite-name-preview">
        {built ? built : 'Name appears when the client and street are filled in.'}
      </p>
      {legacyName && !built && (
        <p className="mt-2 text-[13px] leading-snug text-[var(--nc-muted)]">
          Current name stays “{legacyName}” until the fields above are filled in.
        </p>
      )}
      {exact?.exact && (
        <p className="mt-3 text-[13px] leading-snug text-[var(--nc-danger)]" data-testid="jobsite-exact">
          {exact.name} is already on this phone.
        </p>
      )}
      {similarName && (
        <p className="mt-3 text-[13px] leading-snug text-[var(--nc-warn)]" data-testid="jobsite-similar">
          This looks like “{similarName}”. Save only if it is a different job.
        </p>
      )}
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="jobsite-address">
        Pin address, optional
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
      {editJobsite?.driveFolderId && (
        <p className="mt-4 text-[13px] leading-snug text-[var(--nc-muted)]">
          Drive folder: {editJobsite.driveFolderName || editJobsite.name}. Saving a new name renames that folder too.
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
