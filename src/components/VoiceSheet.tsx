import { Mic } from 'lucide-react'
import { useRef, useState } from 'react'
import { brand } from '../config/brand'
import { useApp } from '../state/useApp'
import { Sheet } from './Sheet'

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null
  onerror: (() => void) | null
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

export function VoiceSheet() {
  const { activeJobsite, saveNote, closeOverlay } = useApp()
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  const [micUnavailable, setMicUnavailable] = useState(false)
  const supported = !micUnavailable && recognitionCtor() != null
  const recRef = useRef<Recognition | null>(null)

  function toggleMic() {
    const Ctor = recognitionCtor()
    if (!Ctor) return
    if (listening && recRef.current) {
      recRef.current.stop()
      setListening(false)
      return
    }
    const recognition = new Ctor()
    recognition.lang = brand.speechLang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let next = ''
      for (let index = 0; index < event.results.length; index += 1) {
        next += event.results[index]?.[0]?.transcript ?? ''
      }
      setText(next)
    }
    recognition.onerror = () => setListening(false)
    recognition.onend = () => setListening(false)
    recRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
      setMicUnavailable(true)
    }
  }

  return (
    <Sheet
      title="Jobsite note"
      onBack={closeOverlay}
      footer={
        <button
          type="button"
          data-testid="save-note"
          disabled={!text.trim() || !activeJobsite}
          onClick={() => void saveNote(text)}
          className="pressable min-h-12 w-full rounded-2xl bg-[var(--nc-gold)] text-[16px] font-semibold text-[var(--nc-gold-ink)] disabled:opacity-50"
        >
          Save to Jobsite Notes
        </button>
      }
    >
      <p className="text-[14px] text-[var(--nc-muted)]">{activeJobsite ? activeJobsite.name : 'Choose a jobsite first'}</p>
      {supported ? (
        <button
          type="button"
          onClick={toggleMic}
          className={`pressable mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl ${
            listening ? 'bg-[var(--nc-gold)] text-[var(--nc-gold-ink)]' : 'bg-[var(--nc-card)]'
          }`}
        >
          <Mic size={20} aria-hidden />
          {listening ? 'Listening… tap to stop' : 'Start voice to text'}
        </button>
      ) : (
        <p className="mt-4 text-[14px] leading-snug text-[var(--nc-muted)]">
          Voice-to-text isn’t available in this browser. Type the note and it still saves to Jobsite Notes.
        </p>
      )}
      <label className="mt-4 block text-[13px] font-medium text-[var(--nc-muted)]" htmlFor="note-text">
        Note
      </label>
      <textarea
        id="note-text"
        data-testid="note-text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={6}
        placeholder="What should the office know?"
        className="mt-1.5 w-full resize-none rounded-xl border border-[var(--nc-line)] bg-[var(--nc-card)] px-3 py-3 text-[var(--nc-text)] outline-none placeholder:text-[var(--nc-muted)] focus:border-[var(--nc-gold)]"
      />
    </Sheet>
  )
}
