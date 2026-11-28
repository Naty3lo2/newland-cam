import { Mic, Pause, Play } from 'lucide-react'
import { useEffect, useReducer, useRef, useState } from 'react'
import { brand } from '../config/brand'
import {
  clearVoiceChunks,
  clearVoiceDraft,
  listVoiceChunks,
  loadVoiceDraft,
  putVoiceChunk,
  saveVoiceDraft,
} from '../lib/db'
import {
  VOICE_AUTOSAVE_MS,
  VOICE_CHUNK_MS,
  VOICE_MIC_RETRY_MS,
  VOICE_MIC_START_MS,
  VOICE_PROACTIVE_RESTART_MS,
  VOICE_SOFT_PAUSE_MS,
  VOICE_TEARDOWN_TIMEOUT_MS,
  canSoftUnmute,
  captureStatusLabel,
  softPauseExpired,
  assembleSegments,
  displayTranscript,
  finalTranscript,
  elapsedActiveMs,
  formatRecordedTime,
  initialVoiceState,
  pickAudioMime,
  pulseRecordingAlert,
  reduceVoice,
  restartDelayMs,
  settleTeardown,
  transcriptAfter,
  voiceCaptureMode,
  voiceChunkKey,
  voiceDebugLine,
  voiceDraftRecord,
  type VoiceChunk,
  type VoiceDraftRecord,
  type VoiceEvent,
  type VoiceState,
} from '../lib/voiceSession'
import { NOTE_TYPES, type NoteTypeSlug } from '../lib/jobName'
import { registerRenewFlush, setRenewBlock } from '../lib/renewGate'
import { appBuild } from '../buildId'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult:
    | ((event: { resultIndex: number; results: ArrayLike<{ 0?: { transcript: string }; isFinal: boolean }> }) => void)
    | null
  onerror: ((event: { error?: string }) => void) | null
  onstart: (() => void) | null
  onaudiostart: (() => void) | null
  onsoundstart: (() => void) | null
  onnomatch: (() => void) | null
  onspeechstart: (() => void) | null
  onspeechend: (() => void) | null
  onaudioend: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort?: () => void
}

type HeldRecognition = {
  gen: number
  listenId: number
  obj: Recognition
  kill: () => void
  ended: boolean
  predecessor: HeldRecognition | null
}

function recognitionCtor(): (new () => Recognition) | null {
  const candidate = window as Window & {
    SpeechRecognition?: new () => Recognition
    webkitSpeechRecognition?: new () => Recognition
  }
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null
}

function voiceReducer(state: VoiceState, event: VoiceEvent): VoiceState {
  return reduceVoice(state, event)
}

export function VoiceSheet() {
  const { activeJobsite, saveNote, closeOverlay } = useApp()
  const [state, dispatch] = useReducer(voiceReducer, undefined, initialVoiceState)
  const [now, setNow] = useState(() => Date.now())
  const [recovery, setRecovery] = useState<VoiceDraftRecord | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [chunkCount, setChunkCount] = useState(0)
  const [debugOn, setDebugOn] = useState(false)
  const [recorderStatus, setRecorderStatus] = useState<'off' | 'recording' | 'inactive'>('off')

  const stateRef = useRef(state)
  const recoveryRef = useRef(recovery)
  const hydratedRef = useRef(hydrated)
  const jobsiteIdRef = useRef<string | null>(activeJobsite?.id ?? null)
  const epochRef = useRef(0)
  const debugTaps = useRef({ count: 0, at: 0 })

  const draftIdRef = useRef('')
  const segmentRef = useRef(0)
  const chunkIndexRef = useRef(0)
  const chunkCountRef = useRef(0)
  const chunksRef = useRef<VoiceChunk[]>([])
  const mimeRef = useRef('')
  const recognitionRef = useRef<HeldRecognition | null>(null)
  const recorderRef = useRef<{ gen: number; obj: MediaRecorder; pump: number } | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const alerted = useRef(false)
  const savingRef = useRef(false)
  const audioUsedRef = useRef(false)
  const persistChain = useRef(Promise.resolve())
  const finalChunkWait = useRef<(() => void) | null>(null)
  const restartTimerRef = useRef(0)
  const micWatchRef = useRef(0)
  const proactiveRef = useRef(0)
  const resumeTapAtRef = useRef<number | null>(null)
  const sawLiveRef = useRef(false)
  const handoffLockRef = useRef(false)
  const mutedThroughRef = useRef('')
  const [noteType, setNoteType] = useState<NoteTypeSlug>('site-walk')

  function clearRetryTimers() {
    window.clearTimeout(restartTimerRef.current)
    restartTimerRef.current = 0
    window.clearTimeout(micWatchRef.current)
    micWatchRef.current = 0
  }

  function clearRestartTimer() {
    clearRetryTimers()
    window.clearTimeout(proactiveRef.current)
    proactiveRef.current = 0
  }

  function dispatchVoice(event: VoiceEvent) {
    stateRef.current = reduceVoice(stateRef.current, event)
    dispatch(event)
  }

  function detachRecognition(recognition: Recognition) {
    recognition.onstart = null
    recognition.onaudiostart = null
    recognition.onsoundstart = null
    recognition.onspeechstart = null
    recognition.onspeechend = null
    recognition.onaudioend = null
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    recognition.onnomatch = null
  }

  function releaseEngines() {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (recognition) {
      recognition.kill()
    }
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder) {
      window.clearInterval(recorder.pump)
      try {
        recorder.obj.requestData()
      } catch {
        /* already stopped */
      }
      try {
        recorder.obj.stop()
      } catch {
        /* already stopped */
      }
    }
    const stream = streamRef.current
    streamRef.current = null
    stream?.getTracks().forEach((track) => {
      try {
        track.stop()
      } catch {
        /* already stopped */
      }
    })
    finalChunkWait.current?.()
    finalChunkWait.current = null
  }

  function persistNow(snapshot = stateRef.current, at = Date.now()) {
    if (!hydratedRef.current || recoveryRef.current || savingRef.current || !draftIdRef.current) {
      return persistChain.current
    }
    const draft = voiceDraftRecord({
      id: draftIdRef.current,
      jobsiteId: jobsiteIdRef.current,
      state: snapshot,
      now: at,
      mimeType: mimeRef.current,
      chunkCount: chunkCountRef.current,
      nextSegment: segmentRef.current,
    })
    if (!draft.text.trim() && draft.chunkCount === 0 && snapshot.phase === 'idle') return persistChain.current
    persistChain.current = persistChain.current
      .then(() => saveVoiceDraft(draft))
      .catch(() => undefined)
    return persistChain.current
  }

  function startSpeech(gen: number, epoch: number, listenId: number, preservePrevious = false): boolean {
    if (epochRef.current !== epoch) return false
    const Ctor = recognitionCtor()
    if (!Ctor) return false
    mutedThroughRef.current = ''
    const previous = recognitionRef.current
    if (!preservePrevious && previous?.gen === gen && previous.listenId === listenId) return true
    if (previous && !preservePrevious) {
      recognitionRef.current = null
      previous.kill()
    }
    const recognition = new Ctor()
    let alive = true
    const kill = () => {
      if (!alive) return
      alive = false
      detachRecognition(recognition)
      try {
        recognition.abort?.()
      } catch {
        /* already ended */
      }
    }
    const startedAt = Date.now()
    let engineAt: number | null = null
    let ended = false
    sawLiveRef.current = false
    const markLive = () => {
      if (!alive || recognitionRef.current?.obj !== recognition) return
      const phase = stateRef.current.phase
      if (stateRef.current.listenId !== listenId) return
      if (phase !== 'recording' && phase !== 'paused') return
      if (phase === 'recording' && stateRef.current.recognizerStatus === 'running' && stateRef.current.segmentStartedAt != null) {
        return
      }
      if (phase === 'paused' && stateRef.current.micHeld && stateRef.current.recognizerStatus === 'running') return
      const holding = recognitionRef.current
      if (holding?.predecessor) {
        const old = holding.predecessor
        holding.predecessor = null
        old.kill()
      }
      sawLiveRef.current = true
      const now = Date.now()
      const resumeMs = resumeTapAtRef.current == null ? null : now - resumeTapAtRef.current
      dispatchVoice({
        type: 'speech-started',
        now,
        listenId,
        latencyMs: now - startedAt,
        engineMs: engineAt == null ? null : engineAt - startedAt,
        resumeMs,
      })
      window.clearTimeout(proactiveRef.current)
      proactiveRef.current = window.setTimeout(() => {
        if (!alive || ended || recognitionRef.current?.obj !== recognition || epochRef.current !== epoch) return
        const handed = startSpeech(stateRef.current.speechGeneration, epoch, listenId, true)
        if (!handed && recognitionRef.current?.obj === recognition) {
          proactiveRef.current = window.setTimeout(() => {
            if (!alive || ended || recognitionRef.current?.obj !== recognition || epochRef.current !== epoch) return
            startSpeech(stateRef.current.speechGeneration, epoch, listenId, true)
          }, 10_000)
        }
      }, VOICE_PROACTIVE_RESTART_MS)
    }
    recognition.lang = brand.speechLang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => {
      engineAt = Date.now()
    }
    recognition.onaudiostart = () => markLive()
    recognition.onresult = (event) => {
      if (epochRef.current !== epoch || recognitionRef.current?.obj !== recognition) return
      if (stateRef.current.listenId !== listenId) return
      const phase = stateRef.current.phase
      if (phase !== 'recording' && phase !== 'paused') return
      markLive()
      let finalText = ''
      let interimText = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const piece = event.results[index]?.[0]?.transcript ?? ''
        if (event.results[index]?.isFinal) finalText += piece
        else interimText += piece
      }
      const heard = `${finalText} ${interimText}`.trim()
      if (stateRef.current.phase !== 'recording') {
        if (heard) mutedThroughRef.current = heard
        return
      }
      const muted = mutedThroughRef.current
      dispatchVoice({
        type: 'result',
        text: muted ? transcriptAfter(finalText, muted) : finalText,
        interim: muted ? transcriptAfter(interimText, muted) : interimText,
        listenId,
      })
    }
    const restartAfterEnd = () => {
      if (ended) return
      ended = true
      const holder = recognitionRef.current
      if (holder?.obj === recognition) holder.ended = true
      if (holder?.predecessor?.obj === recognition) holder.predecessor.ended = true
      window.clearTimeout(proactiveRef.current)
      if (handoffLockRef.current) return
      if (recognitionRef.current?.obj !== recognition || stateRef.current.listenId !== listenId) return
      recognitionRef.current = null
      dispatchVoice({ type: 'speech-end', now: Date.now(), listenId })
      const phase = stateRef.current.phase
      const holdingPause = phase === 'paused' && stateRef.current.captureWanted
      if (
        epochRef.current !== epoch ||
        (phase !== 'recording' && !holdingPause) ||
        stateRef.current.transcriptStalled ||
        stateRef.current.listenId !== listenId
      ) {
        return
      }
      const restarted = startSpeech(stateRef.current.speechGeneration, epoch, stateRef.current.listenId)
      if (restarted) watchForMic(stateRef.current.listenId, epoch)
      else scheduleMicRetry(epoch, stateRef.current.listenId)
    }
    recognition.onerror = (event) => {
      if (recognitionRef.current?.obj !== recognition || stateRef.current.listenId !== listenId) return
      dispatchVoice({ type: 'speech-error', error: event.error ?? '', now: Date.now(), listenId })
      window.setTimeout(() => {
        if (ended || recognitionRef.current?.obj !== recognition) return
        restartAfterEnd()
      }, 1_000)
    }
    recognition.onend = () => restartAfterEnd()
    const session: HeldRecognition = { gen, listenId, obj: recognition, kill, ended: false, predecessor: null }
    if (preservePrevious && previous) {
      session.predecessor = previous
      recognitionRef.current = session
      handoffLockRef.current = true
      try {
        recognition.start()
      } catch {
        handoffLockRef.current = false
        recognitionRef.current = previous
        alive = false
        detachRecognition(recognition)
        return false
      }
      handoffLockRef.current = false
      watchForMic(listenId, epoch)
      return true
    }
    recognitionRef.current = session
    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      alive = false
      return false
    }
    return true
  }

  async function startAudio(gen: number, epoch: number): Promise<boolean> {
    if (epochRef.current !== epoch || stateRef.current.phase !== 'recording') return false
    if (!navigator.mediaDevices?.getUserMedia) return false
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      })
    } catch {
      return false
    }
    if (epochRef.current !== epoch || stateRef.current.phase !== 'recording' || stateRef.current.audioGeneration !== gen) {
      stream.getTracks().forEach((track) => track.stop())
      return false
    }
    const track = stream.getAudioTracks()[0]
    if (!track) {
      stream.getTracks().forEach((item) => item.stop())
      return false
    }
    streamRef.current = stream
    audioUsedRef.current = true
    track.addEventListener('ended', () => {
      if (stateRef.current.phase === 'recording') dispatchVoice({ type: 'track-ended', now: Date.now() })
    })
    const chosen = pickAudioMime((mime) => MediaRecorder.isTypeSupported(mime))
    mimeRef.current = (chosen || 'audio/mp4').split(';')[0] ?? 'audio/mp4'
    let recorder: MediaRecorder
    try {
      recorder = chosen ? new MediaRecorder(stream, { mimeType: chosen }) : new MediaRecorder(stream)
    } catch {
      stream.getTracks().forEach((item) => item.stop())
      streamRef.current = null
      return false
    }
    if (recorder.mimeType) mimeRef.current = recorder.mimeType.split(';')[0] ?? mimeRef.current
    const segment = segmentRef.current
    chunkIndexRef.current = 0
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return
      const index = chunkIndexRef.current
      chunkIndexRef.current += 1
      chunkCountRef.current += 1
      chunksRef.current = [...chunksRef.current, { segment, index, blob: event.data }]
      setChunkCount(chunkCountRef.current)
      void putVoiceChunk(voiceChunkKey(draftIdRef.current, segment, index), event.data)
      finalChunkWait.current?.()
    }
    recorder.onerror = () => {
      if (stateRef.current.phase === 'recording') dispatchVoice({ type: 'track-ended', now: Date.now() })
    }
    try {
      recorder.start(VOICE_CHUNK_MS)
    } catch {
      try {
        recorder.start()
      } catch {
        stream.getTracks().forEach((item) => item.stop())
        streamRef.current = null
        return false
      }
    }
    const pump = window.setInterval(() => {
      if (recorder.state === 'recording') {
        try {
          recorder.requestData()
        } catch {
          /* timeslice already delivers chunks on this browser */
        }
      }
    }, VOICE_CHUNK_MS)
    recorderRef.current = { gen, obj: recorder, pump }
    setRecorderStatus('recording')
    return true
  }

  function armEngines(epoch: number) {
    if (epochRef.current !== epoch || stateRef.current.phase !== 'recording' || stateRef.current.transcriptStalled) return
    const mode = voiceCaptureMode(recognitionCtor() != null)
    if (mode === 'speech') {
      const ok = startSpeech(stateRef.current.speechGeneration, epoch, stateRef.current.listenId)
      if (!ok && epochRef.current === epoch && stateRef.current.phase === 'recording') {
        dispatchVoice({
          type: 'speech-start-failed',
          now: Date.now(),
          error: 'InvalidStateError',
          listenId: stateRef.current.listenId,
        })
        return
      }
      if (ok) watchForMic(stateRef.current.listenId, epoch)
      return
    }
    void startAudio(stateRef.current.audioGeneration, epoch).then((ok) => {
      if (ok || epochRef.current !== epoch || stateRef.current.phase !== 'recording') return
      dispatchVoice({
        type: 'audio-start-failed',
        now: Date.now(),
        reason: 'Microphone is unavailable. Your note is still on this phone.',
      })
    })
  }

  /** iOS only starts the mic if start() runs inside the tap, before any timeout. */
  function beginListeningFromTap() {
    if (stateRef.current.phase === 'recording' && stateRef.current.recognizerStatus === 'running') return
    clearRestartTimer()
    releaseEngines()
    const now = Date.now()
    if (stateRef.current.phase !== 'idle') resumeTapAtRef.current = now
    epochRef.current += 1
    const epoch = epochRef.current
    const mode = voiceCaptureMode(recognitionCtor() != null)
    dispatchVoice(stateRef.current.phase === 'idle' ? { type: 'start', now } : { type: 'resume', now })
    if (mode === 'audio') {
      void startAudio(stateRef.current.audioGeneration, epoch)
      return
    }
    const listenId = stateRef.current.listenId
    const started = startSpeech(stateRef.current.speechGeneration, epoch, listenId)
    if (started && stateRef.current.recognizerStatus !== 'running') watchForMic(listenId, epoch)
    if (!started) scheduleMicRetry(epoch, listenId)
  }

  function scheduleMicRetry(epoch: number, listenId: number) {
    clearRestartTimer()
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = 0
      if (epochRef.current !== epoch || stateRef.current.listenId !== listenId) return
      if (stateRef.current.recognizerStatus === 'running') return
      if (stateRef.current.phase !== 'recording' && stateRef.current.phase !== 'paused') return
      if (stateRef.current.micRetries >= 3) {
        dispatchVoice({ type: 'mic-timeout', now: Date.now(), listenId })
        releaseEngines()
        return
      }
      dispatchVoice({ type: 'mic-timeout', now: Date.now(), listenId })
      const ok = startSpeech(stateRef.current.speechGeneration, epoch, stateRef.current.listenId)
      if (!ok) scheduleMicRetry(epoch, stateRef.current.listenId)
      else watchForMic(stateRef.current.listenId, epoch)
    }, VOICE_MIC_RETRY_MS)
  }

  function watchForMic(listenId: number, epoch: number) {
    window.clearTimeout(micWatchRef.current)
    micWatchRef.current = window.setTimeout(() => {
      micWatchRef.current = 0
      if (epochRef.current !== epoch || stateRef.current.listenId !== listenId) return
      const phase = stateRef.current.phase
      if (phase !== 'recording' && phase !== 'paused') return
      if (stateRef.current.recognizerStatus === 'running') return
      const current = recognitionRef.current
      if (current?.predecessor && !current.predecessor.ended) {
        const old = current.predecessor
        current.predecessor = null
        current.kill()
        recognitionRef.current = old
        return
      }
      if (stateRef.current.micRetries >= 3) {
        dispatchVoice({ type: 'mic-timeout', now: Date.now(), listenId })
        releaseEngines()
        return
      }
      dispatchVoice({ type: 'mic-timeout', now: Date.now(), listenId })
      const retry = startSpeech(stateRef.current.speechGeneration, epoch, stateRef.current.listenId)
      if (!retry) scheduleMicRetry(epoch, stateRef.current.listenId)
      else watchForMic(stateRef.current.listenId, epoch)
    }, VOICE_MIC_START_MS)
  }

  useEffect(() => {
    const text = displayTranscript(state).trim()
    setRenewBlock({
      recording: state.phase === 'recording',
      unsavedNote: Boolean(recovery) || state.phase !== 'idle' || text.length > 0,
    })
  }, [state, recovery])

  useEffect(() => {
    const flush = () => persistNow()
    return registerRenewFlush(flush)
  }, [])

  useEffect(() => {
    return () => setRenewBlock({ recording: false, unsavedNote: false })
  }, [])

  useEffect(() => {
    stateRef.current = state
    recoveryRef.current = recovery
    hydratedRef.current = hydrated
    jobsiteIdRef.current = activeJobsite?.id ?? null
  })

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const draft = await loadVoiceDraft()
      if (cancelled) return
      if (draft && (draft.text.trim() || draft.chunkCount > 0)) {
        draftIdRef.current = draft.id
        segmentRef.current = draft.nextSegment
        chunkCountRef.current = draft.chunkCount
        mimeRef.current = draft.mimeType
        chunksRef.current = await listVoiceChunks(draft.id)
        chunkCountRef.current = Math.max(draft.chunkCount, chunksRef.current.length)
        if (!cancelled) setRecovery(draft)
      } else if (!draftIdRef.current) {
        draftIdRef.current = crypto.randomUUID()
      }
      if (!cancelled) setHydrated(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const flush = () => {
      void persistNow()
    }
    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        flush()
        return
      }
      if (stateRef.current.phase !== 'recording') return
      if (voiceCaptureMode(recognitionCtor() != null) === 'speech') {
        if (!recognitionRef.current) dispatchVoice({ type: 'speech-end', now: Date.now() })
        return
      }
      const track = streamRef.current?.getAudioTracks()[0]
      const recorder = recorderRef.current?.obj
      const dead = !track || track.readyState === 'ended' || !recorder || recorder.state === 'inactive'
      if (dead) dispatchVoice({ type: 'visible-audio-dead', now: Date.now() })
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  useEffect(() => {
    if (state.phase !== 'recording' || state.transcriptStalled) return
    if (voiceCaptureMode(recognitionCtor() != null) === 'speech') return
    if (recognitionRef.current?.listenId === state.listenId) return
    const epoch = epochRef.current
    const delay = restartDelayMs(state.speechStartFailures)
    clearRestartTimer()
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = 0
      armEngines(epoch)
    }, delay)
    return () => clearRestartTimer()
  }, [state.phase, state.speechGeneration, state.speechStartFailures, state.transcriptStalled, state.listenId])

  useEffect(() => {
    if (state.phase !== 'paused' || state.pausedAt == null || !state.micHeld) return
    const wait = Math.max(0, state.pausedAt + VOICE_SOFT_PAUSE_MS - Date.now())
    const timer = window.setTimeout(() => {
      releaseEngines()
      dispatchVoice({ type: 'release-mic', now: Date.now() })
    }, wait)
    return () => window.clearTimeout(timer)
  }, [state.phase, state.pausedAt, state.micHeld])

  useEffect(() => {
    if (state.phase !== 'recording' || state.recognizerStatus !== 'running') return
    const tick = window.setInterval(() => setNow(Date.now()), 250)
    const checkpoint = window.setInterval(() => {
      dispatchVoice({ type: 'checkpoint', now: Date.now() })
    }, VOICE_AUTOSAVE_MS)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(checkpoint)
    }
  }, [state.phase, state.recognizerStatus])

  useEffect(() => {
    if (!hydrated || recovery) return
    const handle = window.setTimeout(() => void persistNow(), 200)
    return () => window.clearTimeout(handle)
  }, [hydrated, recovery, state.committed, state.sessionText, state.phase, state.elapsedMs, state.interruptedReason])

  useEffect(() => {
    if (state.alert && !alerted.current) {
      pulseRecordingAlert(typeof navigator.vibrate === 'function' ? navigator.vibrate.bind(navigator) : undefined)
    }
    alerted.current = state.alert
  }, [state.alert])

  function begin(event?: { preventDefault?: () => void }) {
    event?.preventDefault?.()
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID()
    beginListeningFromTap()
  }

  function pause(event?: { preventDefault?: () => void }) {
    event?.preventDefault?.()
    if (stateRef.current.phase !== 'recording') return
    clearRetryTimers()
    dispatchVoice({ type: 'pause', now: Date.now() })
    void persistNow()
  }

  function resume(event?: { preventDefault?: () => void }) {
    event?.preventDefault?.()
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID()
    const now = Date.now()
    if (stateRef.current.phase === 'paused' && softPauseExpired(stateRef.current.pausedAt, now)) {
      clearRestartTimer()
      releaseEngines()
      dispatchVoice({ type: 'release-mic', now })
    }
    if (recognitionRef.current && canSoftUnmute(stateRef.current, Date.now())) {
      resumeTapAtRef.current = Date.now()
      dispatchVoice({ type: 'resume', now: Date.now() })
      if (stateRef.current.recognizerStatus !== 'running') watchForMic(stateRef.current.listenId, epochRef.current)
      void persistNow()
      return
    }
    beginListeningFromTap()
  }

  function leave() {
    clearRestartTimer()
    epochRef.current += 1
    const at = Date.now()
    if (stateRef.current.phase === 'recording') dispatchVoice({ type: 'pause', now: at })
    releaseEngines()
    savingRef.current = false
    void persistNow(stateRef.current, at)
    closeOverlay()
  }

  async function restore() {
    const draft = recovery
    if (!draft) return
    draftIdRef.current = draft.id
    segmentRef.current = draft.nextSegment
    mimeRef.current = draft.mimeType
    chunksRef.current = await listVoiceChunks(draft.id)
    chunkCountRef.current = Math.max(draft.chunkCount, chunksRef.current.length)
    setChunkCount(chunkCountRef.current)
    dispatchVoice({ type: 'restore', draft })
    setRecovery(null)
  }

  async function discardRecovery() {
    const id = recovery?.id ?? draftIdRef.current
    setRecovery(null)
    chunksRef.current = []
    chunkCountRef.current = 0
    setChunkCount(0)
    chunkIndexRef.current = 0
    segmentRef.current = 0
    draftIdRef.current = crypto.randomUUID()
    dispatchVoice({ type: 'reset' })
    await clearVoiceDraft()
    if (id) await clearVoiceChunks(id)
  }

  async function completeSave(text: string, epoch: number) {
    const chunks = await settleTeardown(
      new Promise<VoiceChunk[]>((resolve) => {
        if (!audioUsedRef.current) {
          resolve(chunksRef.current)
          return
        }
        finalChunkWait.current = () => resolve(chunksRef.current)
      }),
      audioUsedRef.current ? VOICE_TEARDOWN_TIMEOUT_MS : 0,
      chunksRef.current,
    )
    if (epochRef.current !== epoch) return
    const mime = mimeRef.current || 'audio/mp4'
    const speechMode = voiceCaptureMode(recognitionCtor() != null) === 'speech'
    const attachments = speechMode
      ? []
      : assembleSegments(chunks, mime)
          .filter((blob) => blob.size > 0)
          .map((blob) => ({ blob, mimeType: blob.type || mime }))
    savingRef.current = true
    let saved = false
    try {
      const chosen = NOTE_TYPES.find((item) => item.slug === noteType) ?? NOTE_TYPES[0]
      saved = await saveNote(text, attachments, chosen)
    } finally {
      savingRef.current = false
    }
    if (epochRef.current !== epoch) return
    if (!saved) {
      void persistNow(stateRef.current, Date.now())
      return
    }
    const id = draftIdRef.current
    await clearVoiceDraft()
    if (id) await clearVoiceChunks(id)
    if (epochRef.current !== epoch) return
    chunksRef.current = []
    chunkCountRef.current = 0
    setChunkCount(0)
    chunkIndexRef.current = 0
    segmentRef.current = 0
    mimeRef.current = ''
    audioUsedRef.current = false
    draftIdRef.current = crypto.randomUUID()
    dispatchVoice({ type: 'reset' })
  }

  function stopAndSave() {
    clearRestartTimer()
    epochRef.current += 1
    const epoch = epochRef.current
    const at = Date.now()
    if (stateRef.current.phase === 'recording') dispatchVoice({ type: 'pause', now: at })
    releaseEngines()
    const text = displayTranscript(stateRef.current)
    void completeSave(text, epoch)
  }

  function tapTimer() {
    const at = Date.now()
    const previous = debugTaps.current
    const count = at - previous.at > 2_000 ? 1 : previous.count + 1
    debugTaps.current = { count, at }
    if (count >= 5) {
      debugTaps.current = { count: 0, at: 0 }
      setDebugOn((open) => !open)
    }
  }

  const text = displayTranscript(state)
  const lockedText = finalTranscript(state)
  const shownMs = elapsedActiveMs(state, now)
  const recording = state.phase === 'recording'
  const micLive = recording && state.recognizerStatus === 'running'
  const statusLabel = captureStatusLabel(state)
  const sessionOpen = state.phase !== 'idle' || shownMs > 0 || text.trim().length > 0
  const speechMode = voiceCaptureMode(recognitionCtor() != null) === 'speech'
  const canSave =
    text.trim().length > 0 ||
    chunkCount > 0 ||
    recording ||
    state.phase === 'paused' ||
    state.phase === 'interrupted'

  return (
    <Sheet
      title="Jobsite note"
      onBack={leave}
      footer={
        <button
          type="button"
          data-testid="save-note"
          disabled={!canSave || !activeJobsite || Boolean(recovery)}
          onClick={stopAndSave}
          className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)] disabled:opacity-50"
        >
          {recording || state.phase === 'paused' || state.phase === 'interrupted' ? 'Stop / Save' : 'Save to Jobsite Notes'}
        </button>
      }
    >
      <p className="text-[14px] text-[var(--nc-muted)]">{activeJobsite ? activeJobsite.name : 'Choose a jobsite first'}</p>

      {recovery && (
        <div
          role="status"
          data-testid="recovered-note"
          className="mt-4 rounded-2xl border border-[var(--nc-gold)] bg-[var(--nc-card)] px-3.5 py-3"
        >
          <p className="text-[16px] font-semibold">Recovered note</p>
          <p className="mt-1 text-[13px] leading-snug text-[var(--nc-muted)]">
            A dictation was still open on this phone ({formatRecordedTime(recovery.elapsedMs)}). Restore it or discard it.
          </p>
          {recovery.text.trim() && (
            <p className="mt-2 line-clamp-4 text-[14px] leading-snug text-[var(--nc-text)]">{recovery.text}</p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              data-testid="restore-note"
              onClick={() => void restore()}
              className="pressable min-h-11 flex-1 rounded-xl bg-[var(--nc-gold)] text-[15px] font-semibold text-[var(--nc-gold-ink)]"
            >
              Restore
            </button>
            <button
              type="button"
              data-testid="discard-note"
              onClick={() => void discardRecovery()}
              className="pressable min-h-11 flex-1 rounded-xl bg-[var(--nc-card-2)] text-[15px] font-semibold"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {!recovery && state.alert && state.interruptedReason && (
        <div
          role="alert"
          data-testid="recording-interrupted"
          className="mt-4 rounded-2xl border border-[var(--nc-danger)] bg-[var(--nc-card)] px-3.5 py-3"
        >
          <p className="text-[16px] font-semibold">
            {state.transcriptStalled ? 'Live transcript unavailable' : 'Recording stopped'}
          </p>
          <p className="mt-1 text-[13px] leading-snug text-[var(--nc-muted)]">{state.interruptedReason}</p>
          <button
            type="button"
            data-testid="resume-recording"
            onPointerDown={resume}
            className="pressable mt-3 min-h-11 w-full rounded-xl bg-[var(--nc-gold)] text-[15px] font-semibold text-[var(--nc-gold-ink)]"
          >
            Resume recording
          </button>
        </div>
      )}

      {!recovery && (
        <>
          {sessionOpen && (
            <div className="mt-4 flex items-center gap-3">
              <span
                className={`h-3 w-3 rounded-full ${micLive ? 'bg-[var(--nc-danger)]' : 'bg-[var(--nc-line)]'}`}
                aria-hidden
              />
              <button
                type="button"
                data-testid="record-timer"
                onClick={tapTimer}
                className="text-[40px] leading-none font-semibold tabular-nums text-[var(--nc-gold)]"
              >
                {formatRecordedTime(shownMs)}
              </button>
              <span className="text-[13px] text-[var(--nc-muted)]" data-testid="listening">
                {statusLabel}
              </span>
            </div>
          )}
          {debugOn && (
            <p data-testid="voice-debug" className="mt-2 font-mono text-[11px] leading-snug text-[var(--nc-muted)]">
              {voiceDebugLine({
                build: appBuild,
                recognizer: state.recognizerStatus,
                restarts: state.restartCount,
                lastError: state.lastSpeechError,
                recorder: state.phase === 'recording' ? recorderStatus : 'off',
                engineMs: state.lastEngineMs,
                audioMs: state.lastAudioLatencyMs,
                gapMs: state.lastResumeGapMs,
                resumeKind: state.lastResumeKind,
                held: state.micHeld,
              })}
            </p>
          )}

          {state.phase === 'idle' ? (
            <button
              type="button"
              data-testid="start-recording"
              onPointerDown={begin}
              className="pressable mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)]"
            >
              <Mic size={20} aria-hidden />
              Start recording
            </button>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="pause-recording"
                onPointerDown={pause}
                disabled={!recording}
                className="pressable flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-card)] text-[16px] font-semibold disabled:opacity-40"
              >
                <Pause size={18} aria-hidden />
                Pause
              </button>
              <button
                type="button"
                data-testid="resume-recording-row"
                onPointerDown={resume}
                disabled={recording && state.recognizerStatus === 'running'}
                className="pressable flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-card)] text-[16px] font-semibold disabled:opacity-40"
              >
                <Play size={18} aria-hidden />
                Resume
              </button>
            </div>
          )}

          {speechMode ? (
            <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]">
              Live transcript uses the microphone. Audio backup stays off so the words can appear on this iPhone.
            </p>
          ) : (
            <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]">
              Live transcript isn’t available in this browser. Audio still records, and you can type the note.
            </p>
          )}
        </>
      )}

      <p className="mt-4 text-[13px] font-medium text-[var(--nc-muted)]">Note type</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Note type">
        {NOTE_TYPES.map((item) => {
          const selected = noteType === item.slug
          return (
            <button
              key={item.slug}
              type="button"
              data-testid={`note-type-${item.slug}`}
              aria-pressed={selected}
              onClick={() => setNoteType(item.slug)}
              className={`pressable min-h-10 rounded-full px-3 text-[13px] font-semibold ${
                selected
                  ? 'bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]'
                  : 'bg-[var(--nc-card)] text-[var(--nc-text)]'
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </div>
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="note-text">
        Note
      </label>
      {micLive && speechMode && (
        <p
          className="mt-1.5 text-[16px] leading-snug text-[var(--nc-muted)]"
          data-testid="interim-transcript"
          role="status"
          aria-live="polite"
        >
          {state.interimText.trim() ? state.interimText.trim() : 'Listening…'}
        </p>
      )}
      <p data-testid="build-id" className="mt-3 text-center text-[10px] tracking-wide text-[var(--nc-muted)]">
        {appBuild}
      </p>
      <textarea
        id="note-text"
        data-testid="note-text"
        value={recovery ? recovery.text : lockedText}
        readOnly={Boolean(recovery)}
        onChange={(event) => dispatchVoice({ type: 'edit', text: event.target.value })}
        rows={6}
        placeholder={recording ? '' : 'What should the office know?'}
        className="mt-1.5 w-full resize-none rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
    </Sheet>
  )
}
