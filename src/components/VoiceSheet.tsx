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
  VOICE_RESTART_DELAY_MS,
  assembleSegments,
  displayTranscript,
  elapsedActiveMs,
  formatRecordedTime,
  initialVoiceState,
  pickAudioMime,
  pulseRecordingAlert,
  reduceVoice,
  voiceChunkKey,
  voiceDraftRecord,
  type VoiceChunk,
  type VoiceDraftRecord,
  type VoiceState,
} from '../lib/voiceSession'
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
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function recognitionCtor(): (new () => Recognition) | null {
  const candidate = window as Window & {
    SpeechRecognition?: new () => Recognition
    webkitSpeechRecognition?: new () => Recognition
  }
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null
}

function voiceReducer(state: VoiceState, event: Parameters<typeof reduceVoice>[1]): VoiceState {
  return reduceVoice(state, event)
}

export function VoiceSheet() {
  const { activeJobsite, saveNote, closeOverlay } = useApp()
  const [state, dispatch] = useReducer(voiceReducer, undefined, initialVoiceState)
  const [now, setNow] = useState(() => Date.now())
  const [recovery, setRecovery] = useState<VoiceDraftRecord | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [chunkCount, setChunkCount] = useState(0)

  const stateRef = useRef(state)
  const recoveryRef = useRef(recovery)
  const hydratedRef = useRef(hydrated)
  const jobsiteIdRef = useRef<string | null>(activeJobsite?.id ?? null)

  useEffect(() => {
    stateRef.current = state
    recoveryRef.current = recovery
    hydratedRef.current = hydrated
    jobsiteIdRef.current = activeJobsite?.id ?? null
  })

  const draftIdRef = useRef('')
  const segmentRef = useRef(0)
  const chunkIndexRef = useRef(0)
  const chunkCountRef = useRef(0)
  const chunksRef = useRef<VoiceChunk[]>([])
  const mimeRef = useRef('')
  const recognitionRef = useRef<{ gen: number; obj: Recognition } | null>(null)
  const recorderRef = useRef<{ gen: number; obj: MediaRecorder; pump: number; advance: () => void } | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const autoHandled = useRef(0)
  const alerted = useRef(false)
  const savingRef = useRef(false)
  const persistChain = useRef(Promise.resolve())

  function stopAudio() {
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder) {
      window.clearInterval(recorder.pump)
      recorder.advance()
      if (recorder.obj.state !== 'inactive') {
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
    }
    const stream = streamRef.current
    streamRef.current = null
    stream?.getTracks().forEach((track) => track.stop())
  }

  function stopRecognition() {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    try {
      recognition?.obj.stop()
    } catch {
      /* already ended */
    }
  }

  function stopEngines() {
    stopRecognition()
    stopAudio()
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
      nextSegment: segmentRef.current + (recorderRef.current ? 1 : 0),
    })
    if (!draft.text.trim() && draft.chunkCount === 0 && snapshot.phase === 'idle') return persistChain.current
    persistChain.current = persistChain.current
      .then(() => saveVoiceDraft(draft))
      .catch(() => undefined)
    return persistChain.current
  }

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
      try {
        recorderRef.current?.obj.requestData()
      } catch {
        /* recorder already closed */
      }
      void persistNow()
    }
    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        flush()
        return
      }
      if (stateRef.current.phase !== 'recording') return
      const track = streamRef.current?.getAudioTracks()[0]
      const recorder = recorderRef.current?.obj
      const dead = !track || track.readyState === 'ended' || !recorder || recorder.state === 'inactive'
      if (dead) dispatch({ type: 'visible-audio-dead', now: Date.now() })
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', flush)
      flush()
      stopEngines()
    }
  }, [])

  useEffect(() => {
    if (state.phase === 'recording') return
    stopEngines()
  }, [state.phase])

  useEffect(() => {
    if (state.phase !== 'recording') return
    let cancelled = false
    const speechGen = state.speechGeneration
    const audioGen = state.audioGeneration
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled || stateRef.current.phase !== 'recording') return
        if (recorderRef.current?.gen !== audioGen) {
          const audioOk = await startAudio(audioGen)
          if (cancelled || stateRef.current.audioGeneration !== audioGen || stateRef.current.phase !== 'recording') {
            return
          }
          if (!audioOk) {
            dispatch({
              type: 'audio-start-failed',
              now: Date.now(),
              reason: 'Microphone is unavailable. Your note is still on this phone.',
            })
            return
          }
        }
        if (cancelled || stateRef.current.transcriptStalled || !recognitionCtor()) return
        if (recognitionRef.current?.gen === speechGen) return
        const speechOk = startSpeech(speechGen)
        if (!speechOk && stateRef.current.phase === 'recording') {
          dispatch({ type: 'speech-start-failed', now: Date.now() })
        }
      })()
    }, speechGen <= 1 && audioGen <= 1 ? 0 : VOICE_RESTART_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [state.phase, state.speechGeneration, state.audioGeneration])

  useEffect(() => {
    if (state.phase !== 'recording') return
    const tick = window.setInterval(() => setNow(Date.now()), 250)
    const checkpoint = window.setInterval(() => {
      const at = Date.now()
      dispatch({ type: 'checkpoint', now: at })
    }, VOICE_AUTOSAVE_MS)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(checkpoint)
    }
  }, [state.phase])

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

  useEffect(() => {
    if (state.autoResumeToken === 0 || autoHandled.current === state.autoResumeToken) return
    autoHandled.current = state.autoResumeToken
    dispatch({ type: 'resume', now: Date.now() })
  }, [state.autoResumeToken])

  async function startAudio(gen: number): Promise<boolean> {
    stopAudio()
    if (!navigator.mediaDevices?.getUserMedia) return false
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      })
    } catch {
      return false
    }
    if (stateRef.current.phase !== 'recording' || stateRef.current.audioGeneration !== gen) {
      stream.getTracks().forEach((track) => track.stop())
      return false
    }
    const track = stream.getAudioTracks()[0]
    if (!track) {
      stream.getTracks().forEach((item) => item.stop())
      return false
    }
    streamRef.current = stream
    let muteTimer = 0
    track.addEventListener('ended', () => dispatch({ type: 'track-ended', now: Date.now() }))
    track.addEventListener('mute', () => {
      window.clearTimeout(muteTimer)
      muteTimer = window.setTimeout(() => {
        if (track.muted) dispatch({ type: 'track-ended', now: Date.now() })
      }, 1200)
    })
    track.addEventListener('unmute', () => window.clearTimeout(muteTimer))

    const chosen = pickAudioMime((mime) => MediaRecorder.isTypeSupported(mime))
    mimeRef.current = chosen || 'audio/mp4'
    let recorder: MediaRecorder
    try {
      recorder = chosen ? new MediaRecorder(stream, { mimeType: chosen }) : new MediaRecorder(stream)
    } catch {
      stream.getTracks().forEach((item) => item.stop())
      streamRef.current = null
      return false
    }
    if (recorder.mimeType) mimeRef.current = recorder.mimeType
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
    }
    recorder.onerror = () => dispatch({ type: 'track-ended', now: Date.now() })
    let advanced = false
    const advance = () => {
      if (advanced) return
      advanced = true
      if (segmentRef.current === segment) segmentRef.current = segment + 1
      chunkIndexRef.current = 0
    }
    recorder.onstop = () => {
      advance()
      if (recorderRef.current?.obj === recorder && stateRef.current.phase === 'recording') {
        dispatch({ type: 'track-ended', now: Date.now() })
      }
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
          /* timeslice already covers this browser */
        }
      }
    }, VOICE_CHUNK_MS)
    recorderRef.current = { gen, obj: recorder, pump, advance }
    return true
  }

  function startSpeech(gen: number): boolean {
    const Ctor = recognitionCtor()
    if (!Ctor) return true
    stopRecognition()
    const recognition = new Ctor()
    recognition.lang = brand.speechLang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let next = ''
      for (let index = 0; index < event.results.length; index += 1) {
        next += event.results[index]?.[0]?.transcript ?? ''
      }
      dispatch({ type: 'result', text: next })
    }
    recognition.onerror = (event) => {
      dispatch({ type: 'speech-error', error: event.error ?? '', now: Date.now() })
    }
    recognition.onend = () => {
      const stillCurrent = recognitionRef.current?.obj === recognition
      if (!stillCurrent) return
      recognitionRef.current = null
      dispatch({ type: 'speech-end', now: Date.now() })
    }
    recognitionRef.current = { gen, obj: recognition }
    try {
      recognition.start()
      return true
    } catch {
      recognitionRef.current = null
      return false
    }
  }

  function begin() {
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID()
    dispatch({ type: 'start', now: Date.now() })
  }

  function pause() {
    dispatch({ type: 'pause', now: Date.now() })
  }

  function resume() {
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID()
    const at = Date.now()
    dispatch({ type: stateRef.current.phase === 'idle' ? 'start' : 'resume', now: at })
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
    dispatch({ type: 'restore', draft })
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
    dispatch({ type: 'reset' })
    await clearVoiceDraft()
    if (id) await clearVoiceChunks(id)
  }

  async function stopAndSave() {
    const at = Date.now()
    const snapshot =
      stateRef.current.phase === 'recording' ? reduceVoice(stateRef.current, { type: 'pause', now: at }) : stateRef.current
    if (stateRef.current.phase === 'recording') dispatch({ type: 'pause', now: at })
    try {
      recorderRef.current?.obj.requestData()
    } catch {
      /* already inactive */
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120))
    const text = displayTranscript(snapshot)
    const mime = mimeRef.current || 'audio/mp4'
    const attachments = assembleSegments(chunksRef.current, mime).map((blob) => ({
      blob,
      mimeType: blob.type || mime,
    }))
    savingRef.current = true
    const saved = await saveNote(text, attachments)
    savingRef.current = false
    if (!saved) {
      await persistNow(snapshot, at)
      return
    }
    const id = draftIdRef.current
    await clearVoiceDraft()
    if (id) await clearVoiceChunks(id)
    chunksRef.current = []
    chunkCountRef.current = 0
    setChunkCount(0)
    chunkIndexRef.current = 0
    segmentRef.current = 0
    mimeRef.current = ''
    draftIdRef.current = crypto.randomUUID()
    dispatch({ type: 'reset' })
  }

  const text = displayTranscript(state)
  const shownMs = elapsedActiveMs(state, now)
  const recording = state.phase === 'recording'
  const sessionOpen = state.phase !== 'idle' || shownMs > 0 || text.trim().length > 0
  const canSave =
    text.trim().length > 0 ||
    chunkCount > 0 ||
    recording ||
    state.phase === 'paused' ||
    state.phase === 'interrupted'

  return (
    <Sheet
      title="Jobsite note"
      onBack={closeOverlay}
      footer={
        <button
          type="button"
          data-testid="save-note"
          disabled={!canSave || !activeJobsite || Boolean(recovery)}
          onClick={() => void stopAndSave()}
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
          <p className="text-[16px] font-semibold">Recording stopped</p>
          <p className="mt-1 text-[13px] leading-snug text-[var(--nc-muted)]">{state.interruptedReason}</p>
          <button
            type="button"
            data-testid="resume-recording"
            onClick={resume}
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
                className={`h-3 w-3 rounded-full ${recording ? 'bg-[var(--nc-danger)]' : 'bg-[var(--nc-line)]'}`}
                aria-hidden
              />
              <p data-testid="record-timer" className="text-[40px] leading-none font-semibold tabular-nums text-[var(--nc-gold)]">
                {formatRecordedTime(shownMs)}
              </p>
              <span className="text-[13px] text-[var(--nc-muted)]">{recording ? 'Recording' : state.phase === 'paused' ? 'Paused' : 'Stopped'}</span>
            </div>
          )}

          {state.phase === 'idle' ? (
            <button
              type="button"
              data-testid="start-recording"
              onClick={begin}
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
                onClick={pause}
                disabled={!recording}
                className="pressable flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-card)] text-[16px] font-semibold disabled:opacity-40"
              >
                <Pause size={18} aria-hidden />
                Pause
              </button>
              <button
                type="button"
                data-testid="resume-recording-row"
                onClick={resume}
                disabled={recording}
                className="pressable flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--nc-card)] text-[16px] font-semibold disabled:opacity-40"
              >
                <Play size={18} aria-hidden />
                Resume
              </button>
            </div>
          )}

          {!recognitionCtor() && (
            <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]">
              Live transcript isn’t available in this browser. Audio still records, and you can type the note.
            </p>
          )}
          {state.transcriptStalled && recording && (
            <p className="mt-3 text-[13px] leading-snug text-[var(--nc-warn)]">
              Live transcript paused. Audio is still recording.
            </p>
          )}
        </>
      )}

      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="note-text">
        Note
      </label>
      <textarea
        id="note-text"
        data-testid="note-text"
        value={recovery ? recovery.text : text}
        readOnly={Boolean(recovery)}
        onChange={(event) => dispatch({ type: 'edit', text: event.target.value })}
        rows={6}
        placeholder="What should the office know?"
        className="mt-1.5 w-full resize-none rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
    </Sheet>
  )
}
