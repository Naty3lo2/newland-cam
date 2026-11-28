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
 * screen is locked. A burst of failed restarts stops itself and asks for
 * Resume, instead of calling start() in a loop.
 *
 * Live transcript does not share the mic with MediaRecorder. On iPhone Safari
 * that pairing ends recognition immediately and the restart loop locks the page.
 */

export const VOICE_AUTOSAVE_MS = 3000
export const VOICE_CHUNK_MS = 4000
/** Soft ceiling so a forgotten mic pauses instead of running all day. Resume continues. */
export const VOICE_ACTIVE_LIMIT_MS = 60 * 60 * 1000
export const VOICE_RAPID_RESTART_WINDOW_MS = 12_000
/** A session that ends sooner than this, with no words, counts as a failed restart. */
export const VOICE_HEALTHY_SESSION_MS = 2_000
export const VOICE_MAX_SPEECH_FAILURES = 5
/** Never wait longer than this for MediaRecorder.onstop. Save the chunks already in hand. */
export const VOICE_TEARDOWN_TIMEOUT_MS = 1_500
/** If Safari never fires onaudiostart, abort and try a fresh instance. */
export const VOICE_MIC_START_MS = 1_500
/**
 * Cold starts retry slowly. A 400ms loop of start() on iOS Safari resets the
 * cooldown that follows abort(), which is what made Resume take 20–40s.
 * Pause no longer aborts, so this path is only a real new session.
 */
export const VOICE_MIC_RETRY_MS = 1_500
/** After this long paused, drop the mic. Resume then has to start a new session. */
export const VOICE_SOFT_PAUSE_MS = 5 * 60 * 1000

const FATAL_SPEECH_ERRORS = new Set(['not-allowed', 'service-not-allowed'])

/**
 * iOS Safari cannot run webkitSpeechRecognition and getUserMedia/MediaRecorder
 * on the microphone at the same time. Recognition ends immediately, start()
 * throws, and a tight restart loop freezes Pause and Stop. Live transcript
 * wins: audio recording is only used when speech recognition does not exist.
 */
export function voiceCaptureMode(hasSpeechRecognition: boolean): 'speech' | 'audio' {
  return hasSpeechRecognition ? 'speech' : 'audio'
}

export function restartDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return 300
  const steps = [400, 800, 1_600, 3_200, 5_000]
  return steps[Math.min(consecutiveFailures - 1, steps.length - 1)] ?? 5_000
}

export const VOICE_PROACTIVE_RESTART_MS = 45_000

/** iOS often cuts a recognition session off near 60s. Stop just before that so onend can restart while the mic is still ours. */
export function shouldProactiveRestart(msSinceAudioStart: number): boolean {
  return msSinceAudioStart >= VOICE_PROACTIVE_RESTART_MS
}

export function voiceDebugLine(input: {
  build: string
  recognizer: string
  restarts: number
  lastError: string | null
  recorder: string
  engineMs?: number | null
  audioMs?: number | null
  gapMs?: number | null
  resumeKind?: 'soft' | 'cold' | null
  held?: boolean
}): string {
  const engine = input.engineMs == null ? '…' : `${input.engineMs}ms`
  const audio = input.audioMs == null ? '…' : `${input.audioMs}ms`
  const gap = input.gapMs == null ? '…' : `${input.gapMs}ms`
  const kind = input.resumeKind ? `${input.resumeKind} ` : ''
  const held = input.held ? 'on' : 'off'
  return `build ${input.build} · recognizer ${input.recognizer} · restarts ${input.restarts} · last ${input.lastError || 'none'} · recorder ${input.recorder} · engine ${engine} · audio ${audio} · resume ${kind}${gap} · hold ${held}`
}

/** True once a pause has lasted long enough that the mic should be released. */
export function softPauseExpired(pausedAt: number | null, now: number): boolean {
  return pausedAt != null && now - pausedAt >= VOICE_SOFT_PAUSE_MS
}

/**
 * Resume can unmute the session already running. A released mic, or a pause
 * past five minutes, has to call start() again.
 */
export function canSoftUnmute(state: VoiceState, now: number): boolean {
  if (state.phase !== 'paused' || !state.captureWanted) return false
  if (softPauseExpired(state.pausedAt, now)) return false
  return state.recognizerStatus === 'running' || state.recognizerStatus === 'starting'
}

/** A Resume or Start tap may call recognition.start() immediately, even after a lockout. */
export function userTapMayStartSpeech(state: VoiceState): boolean {
  return !(state.phase === 'recording' && state.recognizerStatus === 'running')
}

/**
 * Automatic restarts may wait. A user tap must not: Resume clears the failure
 * count, so the delay in front of that start() is always zero.
 */
export function userResumeDelayMs(state: VoiceState): number {
  if (!userTapMayStartSpeech(state)) return 0
  const resumed =
    state.phase === 'recording' && state.recognizerStatus === 'running'
      ? state
      : reduceVoice(state, { type: 'resume', now: 0 })
  return resumed.speechStartFailures === 0 ? 0 : restartDelayMs(resumed.speechStartFailures)
}

/** Resolves with the pending value, or with `fallback` if it does not finish in time. */
export function settleTeardown<T>(pending: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: T) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(fallback), timeoutMs)
    pending.then(
      (value) => finish(value),
      () => finish(fallback),
    )
  })
}

export type VoicePhase = 'idle' | 'recording' | 'paused' | 'interrupted'

export type VoiceState = {
  phase: VoicePhase
  captureWanted: boolean
  committed: string
  /** Final words from the current SpeechRecognition session. */
  sessionText: string
  /** Hypothesis Safari has heard but not locked in yet. Shown immediately, in grey. */
  interimText: string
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
  /** When the current SpeechRecognition.start() succeeded. */
  sessionStartedAt: number | null
  restartCount: number
  rapidRestartAts: number[]
  recognizerStatus: 'off' | 'starting' | 'running' | 'stopped'
  /** Bumped on Start, Pause, Resume, and Stop so a late onend from an aborted recognizer is ignored. */
  listenId: number
  /** How many times this tap has been retried because the mic never opened. */
  micRetries: number
  lastEngineMs: number | null
  lastAudioLatencyMs: number | null
  lastResumeGapMs: number | null
  /** soft = Resume unmuted a live session. cold = Resume had to call start(). */
  lastResumeKind: 'soft' | 'cold' | null
  /** The recognizer has fired onaudiostart and Pause did not abort it. */
  micHeld: boolean
  pausedAt: number | null
}

export type VoiceEvent =
  | { type: 'start'; now: number }
  | { type: 'pause'; now: number }
  | { type: 'resume'; now: number }
  | { type: 'stop'; now: number }
  | { type: 'reset' }
  | { type: 'edit'; text: string }
  | { type: 'result'; text: string; interim?: string; listenId?: number }
  | { type: 'speech-started'; now: number; listenId?: number; latencyMs?: number; engineMs?: number | null; resumeMs?: number | null }
  | { type: 'mic-timeout'; now: number; listenId?: number }
  | { type: 'speech-end'; now: number; listenId?: number }
  | { type: 'speech-error'; error: string; now: number; listenId?: number }
  | { type: 'speech-start-failed'; now: number; error?: string; listenId?: number }
  | { type: 'track-ended'; now: number }
  | { type: 'permission-lost'; now: number }
  | { type: 'audio-start-failed'; now: number; reason: string }
  | { type: 'visible-audio-dead'; now: number }
  | { type: 'checkpoint'; now: number }
  | { type: 'limit'; now: number }
  | { type: 'release-mic'; now: number }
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
    interimText: '',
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
    sessionStartedAt: null,
    restartCount: 0,
    rapidRestartAts: [],
    recognizerStatus: 'off',
    listenId: 0,
    micRetries: 0,
    lastEngineMs: null,
    lastAudioLatencyMs: null,
    lastResumeGapMs: null,
    lastResumeKind: null,
    micHeld: false,
    pausedAt: null,
  }
}

export function formatRecordedTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function elapsedActiveMs(state: VoiceState, now: number): number {
  if (state.recognizerStatus === 'running' && state.segmentStartedAt != null) {
    return state.elapsedMs + Math.max(0, now - state.segmentStartedAt)
  }
  return state.elapsedMs
}

/** What the sheet should say. Recording/Listening only after the mic is actually open. */
export function captureStatusLabel(state: VoiceState): string {
  if (state.phase === 'recording' && state.recognizerStatus !== 'running') return 'Starting mic…'
  if (state.phase === 'recording') return 'Listening…'
  if (state.phase === 'paused') return 'Paused'
  return 'Stopped'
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

/** Drop words the recognizer already had when the mic was muted. */
export function transcriptAfter(full: string, mutedThrough: string): string {
  return stripRecognizedPrefix(full, mutedThrough)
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

/** Words already locked in. Interim hypotheses stay out of this string. */
export function finalTranscript(state: VoiceState): string {
  return mergeTranscript(state.committed, state.sessionText)
}

/** Locked-in words plus the live hypothesis, for save and recovery. */
export function displayTranscript(state: VoiceState): string {
  return mergeTranscript(finalTranscript(state), state.interimText)
}

export function showListening(state: VoiceState): boolean {
  return state.phase === 'recording' && state.recognizerStatus === 'running' && !state.transcriptStalled
}

function commitSession(state: VoiceState): VoiceState {
  return {
    ...state,
    committed: displayTranscript(state),
    sessionText: '',
    interimText: '',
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

function ignoredListen(state: VoiceState, listenId: number | undefined): boolean {
  return listenId != null && listenId !== state.listenId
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
        interruptedReason: null,
        alert: false,
        transcriptStalled: false,
        speechStartFailures: 0,
        lastSpeechError: null,
        rapidRestartAts: [],
        sessionStartedAt: null,
        segmentStartedAt: null,
        recognizerStatus: 'starting',
        micRetries: 0,
        micHeld: false,
        pausedAt: null,
        speechGeneration: state.speechGeneration + 1,
        audioGeneration: state.audioGeneration + 1,
        listenId: state.listenId + 1,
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
        pausedAt: event.now,
      }
    }
    case 'resume': {
      if (state.phase === 'recording' && state.recognizerStatus === 'running') return state
      const unmute =
        state.micHeld &&
        state.recognizerStatus === 'running' &&
        state.phase === 'paused' &&
        !softPauseExpired(state.pausedAt, event.now)
      if (unmute) {
        return {
          ...commitSession(state),
          phase: 'recording',
          captureWanted: true,
          segmentStartedAt: event.now,
          elapsedMs: state.elapsedMs,
          pausedAt: null,
          micHeld: true,
          recognizerStatus: 'running',
          micRetries: 0,
          interruptedReason: null,
          alert: false,
          transcriptStalled: false,
          speechStartFailures: 0,
          lastSpeechError: null,
          rapidRestartAts: [],
          lastResumeGapMs: 0,
          lastResumeKind: 'soft',
        }
      }
      const adopt =
        state.phase === 'paused' &&
        state.recognizerStatus === 'starting' &&
        state.captureWanted &&
        !softPauseExpired(state.pausedAt, event.now)
      if (adopt) {
        return {
          ...commitSession(state),
          phase: 'recording',
          captureWanted: true,
          segmentStartedAt: null,
          pausedAt: null,
          recognizerStatus: 'starting',
          micRetries: 0,
          interruptedReason: null,
          alert: false,
          transcriptStalled: false,
          speechStartFailures: 0,
          lastSpeechError: null,
          rapidRestartAts: [],
          lastResumeKind: 'cold',
          lastResumeGapMs: null,
        }
      }
      return {
        ...commitSession(state),
        phase: 'recording',
        captureWanted: true,
        segmentStartedAt: null,
        elapsedMs: state.phase === 'recording' ? elapsedActiveMs(state, event.now) : freezeElapsed(state, event.now).elapsedMs,
        micRetries: 0,
        micHeld: false,
        pausedAt: null,
        interruptedReason: null,
        alert: false,
        transcriptStalled: false,
        speechStartFailures: 0,
        lastSpeechError: null,
        rapidRestartAts: [],
        sessionStartedAt: null,
        recognizerStatus: 'starting',
        lastResumeKind: 'cold',
        lastResumeGapMs: null,
        speechGeneration: state.speechGeneration + 1,
        audioGeneration: state.audioGeneration + 1,
        listenId: state.listenId + 1,
      }
    }
    case 'stop':
      return {
        ...freezeElapsed(state, event.now),
        phase: 'idle',
        captureWanted: false,
        alert: false,
        lastSpeechError: null,
        sessionStartedAt: null,
        recognizerStatus: 'stopped',
        micHeld: false,
        pausedAt: null,
        listenId: state.listenId + 1,
      }
    case 'edit':
      return {
        ...state,
        committed: event.text,
        sessionText: '',
        interimText: '',
        editedFrom: state.sessionText,
      }
    case 'result': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase !== 'recording') return state
      const sessionText =
        state.editedFrom != null ? stripRecognizedPrefix(event.text, state.editedFrom) : event.text
      return { ...state, sessionText, interimText: event.interim ?? '' }
    }
    case 'speech-started': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase === 'paused') {
        return {
          ...state,
          micHeld: true,
          recognizerStatus: 'running',
          sessionStartedAt: event.now,
          segmentStartedAt: null,
          micRetries: 0,
          lastSpeechError: null,
          lastEngineMs: event.engineMs === undefined ? state.lastEngineMs : event.engineMs,
          lastAudioLatencyMs: event.latencyMs ?? state.lastAudioLatencyMs,
        }
      }
      if (state.phase !== 'recording') return state
      if (state.recognizerStatus === 'running' && state.segmentStartedAt != null) return state
      return {
        ...state,
        sessionStartedAt: event.now,
        segmentStartedAt: event.now,
        recognizerStatus: 'running',
        micHeld: true,
        lastSpeechError: null,
        micRetries: 0,
        lastEngineMs: event.engineMs === undefined ? state.lastEngineMs : event.engineMs,
        lastAudioLatencyMs: event.latencyMs ?? state.lastAudioLatencyMs,
        lastResumeGapMs: event.resumeMs === undefined ? state.lastResumeGapMs : event.resumeMs,
      }
    }
    case 'mic-timeout': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase === 'paused') {
        if (state.recognizerStatus === 'running') return state
        if (state.micRetries >= 3) {
          return {
            ...state,
            micHeld: false,
            recognizerStatus: 'stopped',
            sessionStartedAt: null,
            micRetries: 0,
          }
        }
        return {
          ...state,
          micRetries: state.micRetries + 1,
          recognizerStatus: 'starting',
          micHeld: false,
          speechGeneration: state.speechGeneration + 1,
        }
      }
      if (state.phase !== 'recording' || state.recognizerStatus === 'running') return state
      if (state.micRetries >= 3) {
        return {
          ...state,
          phase: 'interrupted',
          alert: true,
          recognizerStatus: 'stopped',
          micHeld: false,
          segmentStartedAt: null,
          sessionStartedAt: null,
          micRetries: 0,
          interruptedReason: 'Microphone didn’t start. Tap Resume recording.',
        }
      }
      return {
        ...state,
        micRetries: state.micRetries + 1,
        micHeld: false,
        recognizerStatus: 'starting',
        speechGeneration: state.speechGeneration + 1,
      }
    }
    case 'speech-error': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase === 'paused') {
        if (FATAL_SPEECH_ERRORS.has(event.error)) {
          return {
            ...state,
            phase: 'interrupted',
            interruptedReason: 'Microphone permission was blocked. Your note is still on this phone.',
            alert: true,
            lastSpeechError: event.error,
            sessionStartedAt: null,
            recognizerStatus: 'stopped',
            micHeld: false,
            transcriptStalled: true,
          }
        }
        return { ...state, lastSpeechError: event.error }
      }
      if (state.phase !== 'recording') return { ...state, lastSpeechError: event.error, recognizerStatus: 'stopped', micHeld: false }
      if (FATAL_SPEECH_ERRORS.has(event.error)) {
        return {
          ...freezeElapsed(state, event.now),
          phase: 'interrupted',
          interruptedReason: 'Microphone permission was blocked. Your note is still on this phone.',
          alert: true,
          lastSpeechError: event.error,
          sessionStartedAt: null,
          recognizerStatus: 'stopped',
          micHeld: false,
          transcriptStalled: true,
        }
      }
      return { ...state, lastSpeechError: event.error }
    }
    case 'speech-end': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase === 'paused' && state.captureWanted && !state.transcriptStalled) {
        return {
          ...commitSession(state),
          micHeld: false,
          recognizerStatus: 'starting',
          sessionStartedAt: null,
          segmentStartedAt: null,
          lastSpeechError: null,
          speechStartFailures: 0,
          rapidRestartAts: [],
          restartCount: state.restartCount + 1,
          speechGeneration: state.speechGeneration + 1,
        }
      }
      if (state.phase !== 'recording' || !state.captureWanted || state.transcriptStalled) {
        return { ...commitSession(state), lastSpeechError: null, sessionStartedAt: null, recognizerStatus: 'stopped', micHeld: false }
      }
      if (state.lastSpeechError && FATAL_SPEECH_ERRORS.has(state.lastSpeechError)) {
        return {
          ...freezeElapsed(state, event.now),
          phase: 'interrupted',
          alert: true,
          lastSpeechError: null,
          sessionStartedAt: null,
          recognizerStatus: 'stopped',
          micHeld: false,
          transcriptStalled: true,
          interruptedReason:
            state.interruptedReason ?? 'Microphone permission was blocked. Your note is still on this phone.',
        }
      }
      const produced = state.sessionText.trim().length > 0 || state.interimText.trim().length > 0
      const duration = state.sessionStartedAt == null ? 0 : Math.max(0, event.now - state.sessionStartedAt)
      const healthy = produced || duration >= VOICE_HEALTHY_SESSION_MS
      const committed = commitSession(state)
      if (!healthy) {
        return noteSpeechFailure(committed, event.now, state.lastSpeechError || 'ended')
      }
      const elapsedMs = elapsedActiveMs(state, event.now)
      return {
        ...committed,
        elapsedMs,
        segmentStartedAt: null,
        lastSpeechError: null,
        speechStartFailures: 0,
        rapidRestartAts: [],
        sessionStartedAt: null,
        recognizerStatus: 'starting',
        micHeld: false,
        restartCount: state.restartCount + 1,
        speechGeneration: state.speechGeneration + 1,
      }
    }
    case 'speech-start-failed': {
      if (ignoredListen(state, event.listenId)) return state
      if (state.phase === 'paused') {
        return {
          ...state,
          micHeld: false,
          recognizerStatus: 'stopped',
          lastSpeechError: event.error ?? state.lastSpeechError,
        }
      }
      if (state.phase !== 'recording' || state.transcriptStalled) {
        return { ...state, recognizerStatus: 'stopped', micHeld: false, lastSpeechError: event.error ?? state.lastSpeechError }
      }
      return noteSpeechFailure(state, event.now, event.error || 'InvalidStateError')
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
        sessionStartedAt: null,
        recognizerStatus: 'stopped',
        micHeld: false,
      }
    case 'audio-start-failed':
      return {
        ...freezeElapsed(state, event.now),
        phase: 'interrupted',
        interruptedReason: event.reason,
        alert: true,
        sessionStartedAt: null,
        recognizerStatus: 'stopped',
        micHeld: false,
      }
    case 'checkpoint': {
      if (state.phase !== 'recording' || state.segmentStartedAt == null) return state
      const elapsedMs = elapsedActiveMs(state, event.now)
      if (elapsedMs >= VOICE_ACTIVE_LIMIT_MS) return hitLimit(state, event.now)
      return { ...state, elapsedMs, segmentStartedAt: event.now }
    }
    case 'limit':
      return hitLimit(state, event.now)
    case 'release-mic': {
      if (state.phase === 'recording' && state.recognizerStatus === 'running') return state
      return {
        ...state,
        micHeld: false,
        recognizerStatus: 'stopped',
        sessionStartedAt: null,
        segmentStartedAt: null,
      }
    }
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
    pausedAt: now,
    captureWanted: true,
    alert: true,
    interruptedReason: `Reached ${formatRecordedTime(VOICE_ACTIVE_LIMIT_MS)}. Tap Resume to keep dictating.`,
  }
}

function rememberRapid(ats: readonly number[], now: number): number[] {
  return [...ats, now].filter((stamp) => now - stamp <= VOICE_RAPID_RESTART_WINDOW_MS).slice(-12)
}

/**
 * Count a failed start or an instant empty onend. A few are retried with
 * backoff. A burst stops the loop and asks the user to resume, so Pause and
 * Stop cannot be starved by recognition.start().
 */
function noteSpeechFailure(state: VoiceState, now: number, error: string): VoiceState {
  const speechStartFailures = state.speechStartFailures + 1
  const rapidRestartAts = rememberRapid(state.rapidRestartAts, now)
  const exhausted =
    speechStartFailures >= VOICE_MAX_SPEECH_FAILURES || rapidRestartAts.length >= VOICE_MAX_SPEECH_FAILURES
  if (exhausted) {
    return {
      ...freezeElapsed(state, now),
      phase: 'interrupted',
      captureWanted: true,
      alert: true,
      transcriptStalled: true,
      speechStartFailures,
      rapidRestartAts,
      lastSpeechError: error,
      sessionStartedAt: null,
      recognizerStatus: 'stopped',
      micHeld: false,
      interruptedReason: 'Live transcript stopped. Tap Resume recording.',
    }
  }
  return {
    ...state,
    speechStartFailures,
    rapidRestartAts,
    lastSpeechError: error,
    sessionStartedAt: null,
    recognizerStatus: 'starting',
    micHeld: false,
    restartCount: state.restartCount + 1,
    speechGeneration: state.speechGeneration + 1,
  }
}

function interruptAudio(state: VoiceState, now: number, reason: string): VoiceState {
  if (state.phase !== 'recording' && state.phase !== 'paused') return state
  return {
    ...freezeElapsed(state, now),
    phase: 'interrupted',
    interruptedReason: reason,
    alert: true,
    sessionStartedAt: null,
    recognizerStatus: 'stopped',
    micHeld: false,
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
