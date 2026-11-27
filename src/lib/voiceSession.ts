/**
 * Jobsite voice notes.
 *
 * The previous recorder was one Web Speech session. iOS Safari ends that
 * session on its own — `continuous` is not honored, silence ends it, and a
 * single session also stops around a minute — and the old `onend` / `onerror`
 * handlers simply cleared "listening". This module keeps the note open and
 * starts another session until the user pauses or stops.
 *
 * iOS still will not run the microphone while Safari is backgrounded or the
 * screen is locked. Coming back to the page checks the track and asks for a
 * resume. That limit is the platform, not a timer in this file.
 */

export const VOICE_AUTOSAVE_MS = 3000
export const VOICE_RESTART_DELAY_MS = 250
export const VOICE_CHUNK_MS = 4000
/** Soft ceiling so a forgotten mic pauses instead of running all day. Resume continues. */
export const VOICE_ACTIVE_LIMIT_MS = 60 * 60 * 1000
export const VOICE_RAPID_INTERRUPT_MS = 2000

const FATAL_SPEECH_ERRORS = new Set(['not-allowed', 'service-not-allowed'])

export type VoicePhase = 'idle' | 'recording' | 'paused' | 'interrupted'

export type VoiceState = {
  phase: VoicePhase
  captureWanted: boolean
  committed: string
  sessionText: string
  /** Recognition cumulative text at the moment the user edited the note. */
  editedFrom: string | null
  elapsedMs: number
  segmentStartedAt: number | null
  interruptedReason: string | null
  speechGeneration: number
  audioGeneration: number
  speechStartFailures: number
  transcriptStalled: boolean
  lastSpeechError: string | null
  alert: boolean
  autoResumeToken: number
  lastInterruptAt: number | null
}

export type VoiceEvent =
  | { type: 'start'; now: number }
  | { type: 'pause'; now: number }
  | { type: 'resume'; now: number }
  | { type: 'stop'; now: number }
  | { type: 'reset' }
  | { type: 'edit'; text: string }
  | { type: 'result'; text: string }
  | { type: 'speech-end'; now: number }
  | { type: 'speech-error'; error: string; now: number }
  | { type: 'speech-start-failed'; now: number }
  | { type: 'track-ended'; now: number }
  | { type: 'permission-lost'; now: number }
  | { type: 'audio-start-failed'; now: number; reason: string }
  | { type: 'visible-audio-dead'; now: number }
  | { type: 'checkpoint'; now: number }
  | { type: 'limit'; now: number }
  | { type: 'restore'; draft: VoiceDraftRecord }

export type VoiceDraftRecord = {
  id: string
  jobsiteId: string | null
  text: string
  elapsedMs: number
  updatedAt: number
  mimeType: string
  chunkCount: number
  nextSegment: number
  phase: VoicePhase
  interruptedReason: string | null
}

export function initialVoiceState(): VoiceState {
  return {
    phase: 'idle',
    captureWanted: false,
    committed: '',
    sessionText: '',
    editedFrom: null,
    elapsedMs: 0,
    segmentStartedAt: null,
    interruptedReason: null,
    speechGeneration: 0,
    audioGeneration: 0,
    speechStartFailures: 0,
    transcriptStalled: false,
    lastSpeechError: null,
    alert: false,
    autoResumeToken: 0,
    lastInterruptAt: null,
  }
}

export function formatRecordedTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function elapsedActiveMs(state: VoiceState, now: number): number {
  if (state.phase === 'recording' && state.segmentStartedAt != null) {
    return state.elapsedMs + Math.max(0, now - state.segmentStartedAt)
  }
  return state.elapsedMs
}

/**
 * Append a recognition result without repeating a phrase iOS already returned.
 * Overlap is matched on words so a shared letter cannot eat the sentence.
 */
export function mergeTranscript(base: string, incoming: string): string {
  const right = incoming.replace(/\s+/g, ' ').trim()
  if (!right) return base
  const left = base.replace(/\s+$/g, '')
  if (!left) return right
  const leftWords = left.split(/\s+/)
  const rightWords = right.split(' ')
  const max = Math.min(leftWords.length, rightWords.length)
  for (let size = max; size > 0; size -= 1) {
    const tail = leftWords.slice(-size).join(' ').toLowerCase()
    const head = rightWords.slice(0, size).join(' ').toLowerCase()
    if (tail === head) {
      const extra = rightWords.slice(size).join(' ')
      if (!extra) return left
      return `${left} ${extra}`
    }
  }
  return `${left} ${right}`
}

function stripRecognizedPrefix(full: string, prefix: string): string {
  const normalizedFull = full.replace(/\s+/g, ' ').trim()
  const normalizedPrefix = prefix.replace(/\s+/g, ' ').trim()
  if (!normalizedPrefix) return normalizedFull
  if (normalizedFull.toLowerCase().startsWith(normalizedPrefix.toLowerCase())) {
    return normalizedFull.slice(normalizedPrefix.length).trim()
  }
  return normalizedFull
}

export function displayTranscript(state: VoiceState): string {
  return mergeTranscript(state.committed, state.sessionText)
}

function commitSession(state: VoiceState): VoiceState {
  return {
    ...state,
    committed: displayTranscript(state),
    sessionText: '',
    editedFrom: null,
  }
}

function freezeElapsed(state: VoiceState, now: number): VoiceState {
  return {
    ...commitSession(state),
    elapsedMs: elapsedActiveMs(state, now),
    segmentStartedAt: null,
  }
}

export function reduceVoice(state: VoiceState, event: VoiceEvent): VoiceState {
  switch (event.type) {
    case 'reset':
      return initialVoiceState()
    case 'start': {
      if (state.phase === 'recording') return state
      return {
        ...state,
        phase: 'recording',
        captureWanted: true,
        segmentStartedAt: event.now,
        interruptedReason: null,
        alert: false,
        transcriptStalled: false,
        speechStartFailures: 0,
        lastSpeechError: null,
        speechGeneration: state.speechGeneration + 1,
        audioGeneration: state.audioGeneration + 1,
      }
    }
    case 'pause': {
      if (state.phase !== 'recording') return state
      return {
        ...freezeElapsed(state, event.now),
        phase: 'paused',
        captureWanted: true,
        alert: false,
        lastSpeechError: null,
      }
    }
    case 'resume': {
      if (state.phase === 'recording') return state
      return {
        ...commitSession(state),
        phase: 'recording',
        captureWanted: true,
        segmentStartedAt: event.now,
        interruptedReason: null,
        alert: false,
        transcriptStalled: false,
        speechStartFailures: 0,
        lastSpeechError: null,
        speechGeneration: state.speechGeneration + 1,
        audioGeneration: state.audioGeneration + 1,
      }
    }
    case 'stop':
      return {
        ...freezeElapsed(state, event.now),
        phase: 'idle',
        captureWanted: false,
        alert: false,
        lastSpeechError: null,
      }
    case 'edit':
      return {
        ...state,
        committed: event.text,
        sessionText: '',
        editedFrom: state.sessionText,
      }
    case 'result': {
      if (state.phase !== 'recording') return state
      const sessionText =
        state.editedFrom != null ? stripRecognizedPrefix(event.text, state.editedFrom) : event.text
      return { ...state, sessionText }
    }
    case 'speech-error': {
      if (state.phase !== 'recording') return { ...state, lastSpeechError: null }
      if (FATAL_SPEECH_ERRORS.has(event.error)) {
        return {
          ...freezeElapsed(state, event.now),
          phase: 'interrupted',
          interruptedReason: 'Microphone permission was blocked. Your note is still on this phone.',
          alert: true,
          lastSpeechError: event.error,
        }
      }
      return { ...state, lastSpeechError: event.error }
    }
    case 'speech-end': {
      if (state.phase !== 'recording' || !state.captureWanted) {
        return { ...commitSession(state), lastSpeechError: null }
      }
      if (state.lastSpeechError && FATAL_SPEECH_ERRORS.has(state.lastSpeechError)) {
        return {
          ...freezeElapsed(state, event.now),
          phase: 'interrupted',
          alert: true,
          lastSpeechError: null,
          interruptedReason:
            state.interruptedReason ?? 'Microphone permission was blocked. Your note is still on this phone.',
        }
      }
      if (state.transcriptStalled) {
        return { ...commitSession(state), lastSpeechError: null }
      }
      return {
        ...commitSession(state),
        lastSpeechError: null,
        speechStartFailures: 0,
        speechGeneration: state.speechGeneration + 1,
      }
    }
    case 'speech-start-failed': {
      if (state.phase !== 'recording') return state
      const speechStartFailures = state.speechStartFailures + 1
      if (speechStartFailures >= 3) {
        return { ...commitSession(state), speechStartFailures, transcriptStalled: true }
      }
      return {
        ...state,
        speechStartFailures,
        speechGeneration: state.speechGeneration + 1,
      }
    }
    case 'track-ended':
    case 'visible-audio-dead':
      return interruptAudio(state, event.now, 'The microphone stopped. Your note is still on this phone.')
    case 'permission-lost':
      return {
        ...freezeElapsed(state, event.now),
        phase: 'interrupted',
        interruptedReason: 'Microphone permission was revoked. Your note is still on this phone.',
        alert: true,
        lastInterruptAt: event.now,
      }
    case 'audio-start-failed':
      return {
        ...freezeElapsed(state, event.now),
        phase: 'interrupted',
        interruptedReason: event.reason,
        alert: true,
        lastInterruptAt: event.now,
      }
    case 'checkpoint': {
      if (state.phase !== 'recording' || state.segmentStartedAt == null) return state
      const elapsedMs = elapsedActiveMs(state, event.now)
      if (elapsedMs >= VOICE_ACTIVE_LIMIT_MS) return hitLimit(state, event.now)
      return { ...state, elapsedMs, segmentStartedAt: event.now }
    }
    case 'limit':
      return hitLimit(state, event.now)
    case 'restore':
      return stateFromDraft(event.draft)
    default:
      return state
  }
}

function hitLimit(state: VoiceState, now: number): VoiceState {
  if (state.phase !== 'recording') return state
  return {
    ...freezeElapsed(state, now),
    phase: 'paused',
    captureWanted: true,
    alert: true,
    interruptedReason: `Reached ${formatRecordedTime(VOICE_ACTIVE_LIMIT_MS)}. Tap Resume to keep dictating.`,
  }
}

function interruptAudio(state: VoiceState, now: number, reason: string): VoiceState {
  if (state.phase !== 'recording') return state
  const rapid = state.lastInterruptAt != null && now - state.lastInterruptAt < VOICE_RAPID_INTERRUPT_MS
  const frozen = freezeElapsed(state, now)
  if (rapid) {
    return {
      ...frozen,
      phase: 'interrupted',
      interruptedReason: reason,
      alert: true,
      lastInterruptAt: now,
    }
  }
  return {
    ...frozen,
    phase: 'interrupted',
    interruptedReason: reason,
    alert: false,
    autoResumeToken: state.autoResumeToken + 1,
    lastInterruptAt: now,
  }
}

export function voiceDraftRecord(input: {
  id: string
  jobsiteId: string | null
  state: VoiceState
  now: number
  mimeType: string
  chunkCount: number
  nextSegment: number
}): VoiceDraftRecord {
  return {
    id: input.id,
    jobsiteId: input.jobsiteId,
    text: displayTranscript(input.state),
    elapsedMs: elapsedActiveMs(input.state, input.now),
    updatedAt: input.now,
    mimeType: input.mimeType,
    chunkCount: input.chunkCount,
    nextSegment: input.nextSegment,
    phase: input.state.phase,
    interruptedReason: input.state.interruptedReason,
  }
}

export function stateFromDraft(draft: VoiceDraftRecord): VoiceState {
  return {
    ...initialVoiceState(),
    phase: 'paused',
    captureWanted: true,
    committed: draft.text,
    elapsedMs: draft.elapsedMs,
    interruptedReason: draft.interruptedReason,
    alert: draft.phase === 'interrupted' || Boolean(draft.interruptedReason),
  }
}

export function pickAudioMime(supported: (mime: string) => boolean): string {
  const candidates = ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
  return candidates.find((mime) => supported(mime)) ?? ''
}

export function pulseRecordingAlert(vibrate: ((pattern: number | number[]) => boolean) | undefined): void {
  if (!vibrate) return
  vibrate([180, 80, 180, 80, 280])
}

export type VoiceChunk = { segment: number; index: number; blob: Blob }

export function voiceChunkKey(draftId: string, segment: number, index: number): string {
  return `${draftId}:${segment}:${index}`
}

export function parseVoiceChunkKey(key: string): { draftId: string; segment: number; index: number } | null {
  const match = key.match(/^(.*):(\d+):(\d+)$/)
  if (!match?.[1] || match[2] == null || match[3] == null) return null
  return { draftId: match[1], segment: Number(match[2]), index: Number(match[3]) }
}

export function assembleSegments(chunks: readonly VoiceChunk[], mimeType: string): Blob[] {
  const groups = new Map<number, VoiceChunk[]>()
  for (const chunk of chunks) {
    const list = groups.get(chunk.segment) ?? []
    list.push(chunk)
    groups.set(chunk.segment, list)
  }
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => {
      list.sort((a, b) => a.index - b.index)
      return new Blob(
        list.map((item) => item.blob),
        { type: mimeType || list[0]?.blob.type || 'audio/mp4' },
      )
    })
    .filter((blob) => blob.size > 0)
}
