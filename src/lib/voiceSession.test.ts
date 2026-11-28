import { describe, expect, it } from 'vitest'
import { noteFileText } from './driveMeta'
import { buildNoteAudioFilename } from './filename'
import {
  VOICE_ACTIVE_LIMIT_MS,
  VOICE_AUTOSAVE_MS,
  VOICE_MAX_SPEECH_FAILURES,
  VOICE_MIC_START_MS,
  captureStatusLabel,
  canSoftUnmute,
  assembleSegments,
  displayTranscript,
  finalTranscript,
  shouldProactiveRestart,
  showListening,
  elapsedActiveMs,
  formatRecordedTime,
  initialVoiceState,
  userResumeDelayMs,
  userTapMayStartSpeech,
  mergeTranscript,
  transcriptAfter,
  pulseRecordingAlert,
  reduceVoice,
  restartDelayMs,
  settleTeardown,
  stateFromDraft,
  voiceCaptureMode,
  voiceDebugLine,
  voiceDraftRecord,
  type VoiceState,
} from './voiceSession'

function start(now = 0): VoiceState {
  return reduceVoice(initialVoiceState(), { type: 'start', now })
}

function live(state: VoiceState, now: number): VoiceState {
  return reduceVoice(state, { type: 'speech-started', now, listenId: state.listenId })
}

describe('voice transcript merge', () => {
  it('appends a new sentence', () => {
    expect(mergeTranscript('North wall is open.', 'Needs a header.')).toBe('North wall is open. Needs a header.')
  })

  it('does not duplicate a phrase iOS repeats on restart', () => {
    expect(mergeTranscript('the north wall is cracked', 'the north wall is cracked')).toBe('the north wall is cracked')
    expect(mergeTranscript('the north wall is cracked', 'is cracked and needs paint')).toBe(
      'the north wall is cracked and needs paint',
    )
  })

  it('shows interim words before they are final and keeps them on save', () => {
    let state = live(start(), 0)
    expect(showListening(state)).toBe(true)
    state = reduceVoice(state, { type: 'result', text: '', interim: 'north wall' })
    expect(finalTranscript(state)).toBe('')
    expect(state.interimText).toBe('north wall')
    expect(displayTranscript(state)).toBe('north wall')
    state = reduceVoice(state, { type: 'result', text: 'north wall', interim: 'is open' })
    expect(finalTranscript(state)).toBe('north wall')
    expect(displayTranscript(state)).toBe('north wall is open')
    state = reduceVoice(state, { type: 'speech-end', now: 3_000 })
    expect(finalTranscript(state)).toBe('north wall is open')
    expect(state.interimText).toBe('')
    expect(showListening(state)).toBe(false)
    expect(captureStatusLabel(state)).toBe('Starting mic…')
  })

  it('keeps a manual edit and only appends speech that follows it', () => {
    let state = start()
    state = reduceVoice(state, { type: 'result', text: 'north wall cracked' })
    state = reduceVoice(state, { type: 'edit', text: 'north wall is cracked' })
    state = reduceVoice(state, { type: 'result', text: 'north wall cracked and wet' })
    expect(displayTranscript(state)).toBe('north wall is cracked and wet')
  })
})

describe('voice recognition restart', () => {
  it('restarts on speech end while the user is still recording and keeps the clock', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'walk one' })
    state = reduceVoice(state, { type: 'speech-end', now: 60_000 })
    expect(state.phase).toBe('recording')
    expect(state.speechGeneration).toBe(2)
    expect(displayTranscript(state)).toBe('walk one')
    expect(state.elapsedMs).toBe(60_000)
    expect(elapsedActiveMs(state, 60_000)).toBe(60_000)
  })

  it('keeps dictating through ten minute-long sessions without duplicating', () => {
    let state = live(start(0), 0)
    for (let minute = 1; minute <= 10; minute += 1) {
      state = reduceVoice(state, { type: 'result', text: `walk ${minute}` })
      state = reduceVoice(state, { type: 'speech-end', now: minute * 60_000 })
      expect(state.phase).toBe('recording')
      if (minute < 10) state = live(state, minute * 60_000)
    }
    expect(state.speechGeneration).toBe(11)
    expect(displayTranscript(state)).toBe(
      'walk 1 walk 2 walk 3 walk 4 walk 5 walk 6 walk 7 walk 8 walk 9 walk 10',
    )
    expect(elapsedActiveMs(state, 10 * 60_000)).toBe(10 * 60_000)
    expect(10 * 60_000).toBeLessThan(VOICE_ACTIVE_LIMIT_MS)
  })

  it('soft pause keeps the mic, drops words, and restarts quietly when the session ends', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'hold here' })
    const generation = state.speechGeneration
    const listenId = state.listenId
    state = reduceVoice(state, { type: 'pause', now: 5_000 })
    expect(state.phase).toBe('paused')
    expect(state.recognizerStatus).toBe('running')
    expect(state.micHeld).toBe(true)
    expect(state.listenId).toBe(listenId)
    expect(captureStatusLabel(state)).toBe('Paused')
    expect(showListening(state)).toBe(false)
    state = reduceVoice(state, { type: 'result', text: 'said while paused', interim: 'no', listenId })
    expect(displayTranscript(state)).toBe('hold here')
    state = reduceVoice(state, { type: 'speech-end', now: 5_100, listenId })
    expect(state.phase).toBe('paused')
    expect(state.speechGeneration).toBe(generation + 1)
    expect(state.recognizerStatus).toBe('starting')
    expect(state.micHeld).toBe(false)
    expect(displayTranscript(state)).toBe('hold here')
    expect(elapsedActiveMs(state, 20_000)).toBe(5_000)
    state = reduceVoice(state, { type: 'speech-started', now: 6_000, listenId })
    expect(state.phase).toBe('paused')
    expect(state.micHeld).toBe(true)
    expect(state.recognizerStatus).toBe('running')
    expect(elapsedActiveMs(state, 20_000)).toBe(5_000)
    expect(canSoftUnmute(state, 6_100)).toBe(true)
    expect(transcriptAfter('hold here and then more', 'hold here and then')).toBe('more')
  })

  it('treats no-speech as a restart and blocks permission errors', () => {
    let quiet = start()
    quiet = reduceVoice(quiet, { type: 'speech-error', error: 'no-speech', now: 1_000 })
    expect(quiet.phase).toBe('recording')
    quiet = reduceVoice(quiet, { type: 'speech-end', now: 1_000 })
    expect(quiet.phase).toBe('recording')
    expect(quiet.speechGeneration).toBe(2)

    let denied = live(start(), 0)
    denied = reduceVoice(denied, { type: 'result', text: 'before the block' })
    denied = reduceVoice(denied, { type: 'speech-error', error: 'not-allowed', now: 4_000 })
    expect(denied.phase).toBe('interrupted')
    expect(denied.alert).toBe(true)
    expect(displayTranscript(denied)).toBe('before the block')
    expect(denied.elapsedMs).toBe(4_000)
    const generation = denied.speechGeneration
    denied = reduceVoice(denied, { type: 'speech-end', now: 4_100 })
    expect(denied.speechGeneration).toBe(generation)
  })

  it('gives up when recognition.start keeps throwing', () => {
    let state = start(0)
    for (let attempt = 0; attempt < VOICE_MAX_SPEECH_FAILURES - 1; attempt += 1) {
      state = reduceVoice(state, {
        type: 'speech-start-failed',
        now: 1_000 + attempt * 10,
        error: 'InvalidStateError',
      })
      expect(state.phase).toBe('recording')
    }
    const generation = state.speechGeneration
    state = reduceVoice(state, { type: 'speech-start-failed', now: 2_000, error: 'InvalidStateError' })
    expect(state.phase).toBe('interrupted')
    expect(state.alert).toBe(true)
    expect(state.transcriptStalled).toBe(true)
    expect(state.speechGeneration).toBe(generation)
    expect(state.interruptedReason).toMatch(/Resume recording/)
    state = reduceVoice(state, { type: 'speech-start-failed', now: 3_000, error: 'InvalidStateError' })
    expect(state.speechGeneration).toBe(generation)
  })

  it('stops a burst of empty recognition restarts instead of spinning', () => {
    let state = start(0)
    for (let attempt = 0; attempt < 8 && state.phase === 'recording'; attempt += 1) {
      state = reduceVoice(state, { type: 'speech-end', now: 100 + attempt * 40 })
    }
    expect(state.phase).toBe('interrupted')
    expect(state.alert).toBe(true)
    expect(state.speechGeneration).toBeLessThan(8)
    const generation = state.speechGeneration
    state = reduceVoice(state, { type: 'speech-end', now: 5_000 })
    expect(state.phase).toBe('interrupted')
    expect(state.speechGeneration).toBe(generation)
  })

  it('resume unmutes a held mic immediately and ignores words from the pause', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'kept', listenId: state.listenId })
    const listenId = state.listenId
    state = reduceVoice(state, { type: 'pause', now: 12_000 })
    expect(captureStatusLabel(state)).toBe('Paused')
    expect(showListening(state)).toBe(false)
    expect(elapsedActiveMs(state, 46_000)).toBe(12_000)
    state = reduceVoice(state, { type: 'result', text: 'while paused', interim: 'no', listenId })
    state = reduceVoice(state, { type: 'speech-started', now: 20_000, listenId, latencyMs: 4 })
    expect(state.interimText).toBe('')
    expect(finalTranscript(state)).toBe('kept')
    expect(elapsedActiveMs(state, 46_000)).toBe(12_000)

    state = reduceVoice(state, { type: 'resume', now: 46_000 })
    expect(captureStatusLabel(state)).toBe('Listening…')
    expect(showListening(state)).toBe(true)
    expect(state.lastResumeKind).toBe('soft')
    expect(state.lastResumeGapMs).toBe(0)
    expect(state.listenId).toBe(listenId)
    expect(elapsedActiveMs(state, 50_000)).toBe(16_000)
    state = reduceVoice(state, { type: 'result', text: 'kept and after', listenId })
    expect(finalTranscript(state)).toBe('kept and after')
  })

  it('releases the mic after five minutes paused so the next Resume is a cold start', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'pause', now: 1_000 })
    expect(canSoftUnmute(state, 1_000 + 5 * 60_000 - 1)).toBe(true)
    state = reduceVoice(state, { type: 'release-mic', now: 1_000 + 5 * 60_000 })
    expect(state.micHeld).toBe(false)
    expect(state.recognizerStatus).toBe('stopped')
    expect(canSoftUnmute(state, 1_000 + 5 * 60_000)).toBe(false)
    state = reduceVoice(state, { type: 'resume', now: 1_000 + 5 * 60_000 })
    expect(state.phase).toBe('recording')
    expect(state.lastResumeKind).toBe('cold')
    expect(captureStatusLabel(state)).toBe('Starting mic…')
    expect(showListening(state)).toBe(false)
    expect(elapsedActiveMs(state, 400_000)).toBe(1_000)
  })

  it('a second Pause then Resume drops a carried-over backoff', () => {
    let state = start(0)
    state = reduceVoice(state, { type: 'speech-started', now: 10, listenId: state.listenId })
    state = reduceVoice(state, { type: 'result', text: 'first pass', listenId: state.listenId })
    state = reduceVoice(state, { type: 'pause', now: 60_000 })
    state = reduceVoice(state, { type: 'resume', now: 61_000 })
    const firstResume = state.listenId
    state = reduceVoice(state, { type: 'speech-started', now: 61_000, listenId: firstResume })
    for (let attempt = 0; attempt < VOICE_MAX_SPEECH_FAILURES - 1; attempt += 1) {
      state = reduceVoice(state, {
        type: 'speech-start-failed',
        now: 70_000 + attempt * 40,
        error: 'InvalidStateError',
        listenId: state.listenId,
      })
    }
    expect(restartDelayMs(state.speechStartFailures)).toBeGreaterThan(1_000)
    const backedOff = state.listenId
    state = reduceVoice(state, { type: 'pause', now: 120_000 })
    state = reduceVoice(state, { type: 'speech-end', now: 120_500, listenId: backedOff })
    state = reduceVoice(state, { type: 'speech-error', error: 'aborted', now: 120_600, listenId: backedOff })
    expect(state.phase).toBe('paused')
    expect(userResumeDelayMs(state)).toBe(0)
    state = reduceVoice(state, { type: 'resume', now: 121_000 })
    expect(state.phase).toBe('recording')
    expect(state.speechStartFailures).toBe(0)
    expect(state.rapidRestartAts).toEqual([])
    expect(state.transcriptStalled).toBe(false)
    expect(userResumeDelayMs(reduceVoice(state, { type: 'pause', now: 130_000 }))).toBe(0)
    expect(finalTranscript(state)).toBe('first pass')
  })

  it('a Resume tap clears a restart lockout', () => {
    let state = start(0)
    for (let attempt = 0; attempt < VOICE_MAX_SPEECH_FAILURES; attempt += 1) {
      state = reduceVoice(state, {
        type: 'speech-start-failed',
        now: 1_000 + attempt,
        error: 'InvalidStateError',
      })
    }
    expect(state.transcriptStalled).toBe(true)
    expect(userTapMayStartSpeech(state)).toBe(true)
    state = reduceVoice(state, { type: 'resume', now: 9_000 })
    expect(state.phase).toBe('recording')
    expect(state.transcriptStalled).toBe(false)
    expect(state.speechStartFailures).toBe(0)
    expect(state.rapidRestartAts).toEqual([])
  })

  it('does not count time or say Listening until the mic actually opens', () => {
    let state = start(0)
    expect(captureStatusLabel(state)).toBe('Starting mic…')
    expect(showListening(state)).toBe(false)
    expect(elapsedActiveMs(state, 4_000)).toBe(0)
    state = live(state, 1_000)
    expect(captureStatusLabel(state)).toBe('Listening…')
    expect(showListening(state)).toBe(true)
    expect(elapsedActiveMs(state, 4_000)).toBe(3_000)
  })

  it('retries a mic that never opens three times, then asks for Resume', () => {
    let state = start(0)
    for (let retry = 1; retry <= 3; retry += 1) {
      state = reduceVoice(state, { type: 'mic-timeout', now: VOICE_MIC_START_MS * retry, listenId: state.listenId })
      expect(state.phase).toBe('recording')
      expect(state.micRetries).toBe(retry)
      expect(captureStatusLabel(state)).toBe('Starting mic…')
      expect(elapsedActiveMs(state, 20_000)).toBe(0)
    }
    state = reduceVoice(state, { type: 'mic-timeout', now: VOICE_MIC_START_MS * 4, listenId: state.listenId })
    expect(state.phase).toBe('interrupted')
    expect(state.alert).toBe(true)
    expect(state.recognizerStatus).toBe('stopped')
    expect(state.interruptedReason).toMatch(/Resume recording/)
    expect(captureStatusLabel(state)).toBe('Stopped')
  })

  it('freezes Listening on every recognition end until the next audiostart', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'hello', listenId: state.listenId })
    expect(captureStatusLabel(state)).toBe('Listening…')
    state = reduceVoice(state, { type: 'speech-end', now: 60_000, listenId: state.listenId })
    expect(captureStatusLabel(state)).toBe('Starting mic…')
    expect(elapsedActiveMs(state, 84_000)).toBe(60_000)
    state = live(state, 84_000)
    expect(captureStatusLabel(state)).toBe('Listening…')
    expect(elapsedActiveMs(state, 90_000)).toBe(66_000)
  })

  it('pause stays paused when a restart fails, and stop ignores late events', () => {
    let paused = reduceVoice(live(start(0), 0), { type: 'pause', now: 100 })
    const pausedGeneration = paused.speechGeneration
    paused = reduceVoice(paused, { type: 'speech-start-failed', now: 120, error: 'InvalidStateError' })
    expect(paused.phase).toBe('paused')
    expect(paused.recognizerStatus).toBe('stopped')
    expect(paused.speechGeneration).toBe(pausedGeneration)
    paused = reduceVoice(paused, { type: 'speech-end', now: 140 })
    expect(paused.phase).toBe('paused')
    expect(paused.speechGeneration).toBe(pausedGeneration + 1)
    expect(captureStatusLabel(paused)).toBe('Paused')
    expect(elapsedActiveMs(paused, 10_000)).toBe(100)

    let stopped = reduceVoice(start(0), { type: 'stop', now: 100 })
    const stoppedGeneration = stopped.speechGeneration
    stopped = reduceVoice(stopped, { type: 'speech-end', now: 200 })
    stopped = reduceVoice(stopped, { type: 'speech-start-failed', now: 220, error: 'InvalidStateError' })
    expect(stopped.phase).toBe('idle')
    expect(stopped.captureWanted).toBe(false)
    expect(stopped.speechGeneration).toBe(stoppedGeneration)
  })

  it('backs off between recognition restarts', () => {
    expect(restartDelayMs(0)).toBeLessThan(restartDelayMs(1))
    expect(restartDelayMs(1)).toBeLessThan(restartDelayMs(4))
    expect(restartDelayMs(20)).toBe(5_000)
    expect(shouldProactiveRestart(44_000)).toBe(false)
    expect(shouldProactiveRestart(45_000)).toBe(true)
    expect(voiceCaptureMode(true)).toBe('speech')
    expect(voiceCaptureMode(false)).toBe('audio')
  })
})

describe('voice autosave and recovery', () => {
  it('snapshots text on each result and restores it paused', () => {
    let state = live(start(1_000), 1_000)
    state = reduceVoice(state, { type: 'result', text: 'slab is wet' })
    const draft = voiceDraftRecord({
      id: 'draft-1',
      jobsiteId: 'site-1',
      state,
      now: 4_000,
      mimeType: 'audio/mp4',
      chunkCount: 2,
      nextSegment: 1,
    })
    expect(draft.text).toBe('slab is wet')
    expect(draft.elapsedMs).toBe(3_000)
    expect(draft.chunkCount).toBe(2)
    expect(VOICE_AUTOSAVE_MS).toBeLessThanOrEqual(5_000)

    const restored = stateFromDraft(draft)
    expect(restored.phase).toBe('paused')
    expect(displayTranscript(restored)).toBe('slab is wet')
    expect(restored.elapsedMs).toBe(3_000)
    const resumed = live(reduceVoice(restored, { type: 'resume', now: 9_000 }), 9_000)
    expect(elapsedActiveMs(resumed, 11_000)).toBe(5_000)
  })

  it('checkpoints elapsed time without counting a pause', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'checkpoint', now: 3_000 })
    state = reduceVoice(state, { type: 'checkpoint', now: 6_000 })
    expect(elapsedActiveMs(state, 6_000)).toBe(6_000)
    state = reduceVoice(state, { type: 'pause', now: 7_500 })
    state = live(reduceVoice(state, { type: 'resume', now: 10_000 }), 10_000)
    expect(elapsedActiveMs(state, 12_000)).toBe(9_500)
  })

  it('pauses at the soft limit without dropping the transcript', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'still walking' })
    state = reduceVoice(state, { type: 'limit', now: VOICE_ACTIVE_LIMIT_MS })
    expect(state.phase).toBe('paused')
    expect(state.alert).toBe(true)
    expect(displayTranscript(state)).toBe('still walking')
    expect(state.elapsedMs).toBe(VOICE_ACTIVE_LIMIT_MS)
    expect(formatRecordedTime(state.elapsedMs)).toBe('60:00')
  })
})

describe('voice interruptions', () => {
  it('keeps the transcript and shows Resume when the mic track ends', () => {
    let state = live(start(0), 0)
    state = reduceVoice(state, { type: 'result', text: 'door frame' })
    state = reduceVoice(state, { type: 'track-ended', now: 8_000 })
    expect(state.phase).toBe('interrupted')
    expect(state.alert).toBe(true)
    expect(displayTranscript(state)).toBe('door frame')
    expect(state.elapsedMs).toBe(8_000)
    const generation = state.speechGeneration
    state = reduceVoice(state, { type: 'speech-end', now: 8_100 })
    expect(state.phase).toBe('interrupted')
    expect(state.speechGeneration).toBe(generation)
  })

  it('saves the chunks already captured when MediaRecorder onstop never fires', async () => {
    const pending = new Promise<string[]>(() => {})
    const saved = await settleTeardown(pending, 20, ['chunk-a'])
    expect(saved).toEqual(['chunk-a'])
  })

  it('formats the hidden on-device debug line', () => {
    expect(
      voiceDebugLine({
        build: '524fe3b',
        recognizer: 'running',
        restarts: 4,
        lastError: 'audio-capture',
        recorder: 'off',
        engineMs: 40,
        audioMs: 24000,
        gapMs: 41000,
        resumeKind: 'cold',
        held: true,
      }),
    ).toBe(
      'build 524fe3b · recognizer running · restarts 4 · last audio-capture · recorder off · engine 40ms · audio 24000ms · resume cold 41000ms · hold on',
    )
  })

  it('alerts when the microphone cannot be opened again', () => {
    let state = start()
    state = reduceVoice(state, { type: 'result', text: 'kept' })
    state = reduceVoice(state, {
      type: 'audio-start-failed',
      now: 2_000,
      reason: 'Microphone is unavailable. Your note is still on this phone.',
    })
    expect(state.phase).toBe('interrupted')
    expect(state.alert).toBe(true)
    expect(displayTranscript(state)).toBe('kept')
    const pulses: number[][] = []
    pulseRecordingAlert((pattern) => {
      pulses.push(pattern as number[])
      return true
    })
    expect(pulses[0]?.length).toBeGreaterThan(0)
  })

  it('names the audio file next to the transcript', () => {
    const filename = buildNoteAudioFilename('20261127-235000', 'audio/mp4;codecs=mp4a', 1)
    const second = buildNoteAudioFilename('20261127-235000', 'audio/webm;codecs=opus', 2)
    expect(filename).toBe('20261127-235000_note.m4a')
    expect(second).toBe('20261127-235000_note-2.webm')
    expect(
      noteFileText({
        jobsiteName: 'River Warehouse',
        capturedAtLocal: '2026:11:27 23:50:00',
        text: 'North wall is open.',
        audioFilenames: [filename],
      }),
    ).toContain(`Audio: ${filename}`)
  })

  it('assembles audio chunks in segment order', () => {
    const blobs = assembleSegments(
      [
        { segment: 1, index: 0, blob: new Blob(['b']) },
        { segment: 0, index: 1, blob: new Blob(['B']) },
        { segment: 0, index: 0, blob: new Blob(['A']) },
      ],
      'audio/mp4',
    )
    expect(blobs).toHaveLength(2)
    expect(blobs[0]?.size).toBe(2)
    expect(blobs[1]?.size).toBe(1)
    expect(blobs[0]?.type).toBe('audio/mp4')
  })
})
