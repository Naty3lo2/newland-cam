import { Component, useEffect, useRef, type ReactNode } from 'react'
import { Banner } from './components/Banner'
import { CameraHome } from './components/CameraHome'
import { CaptureSession } from './components/CaptureSession'
import { DumpReview } from './components/DumpReview'
import { JobsScreen } from './components/JobsScreen'
import { JobFolderSheet } from './components/JobFolderSheet'
import { JobsiteForm } from './components/JobsiteForm'
import { JobsiteSheet } from './components/JobsiteSheet'
import { TabBar } from './components/TabBar'
import { UploadsScreen } from './components/UploadsScreen'
import { VoiceSheet } from './components/VoiceSheet'
import { AppProvider } from './state/AppProvider'
import { registerPickers } from './state/pickers'
import { useApp } from './state/useApp'

export default function App() {
  return (
    <AppErrorBoundary>
      <AppProvider>
        <Shell />
      </AppProvider>
    </AppErrorBoundary>
  )
}

function Shell() {
  const api = useApp()
  const takeRef = useRef<HTMLInputElement>(null)
  const dumpRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    registerPickers({
      take: () => takeRef.current?.click(),
      dump: () => dumpRef.current?.click(),
    })
  }, [])

  return (
    <div className="min-h-dvh bg-[var(--nc-deep)] text-[var(--nc-text)]">
      <div
        className="relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden bg-[var(--nc-bg)]"
        data-testid="app-frame"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-[18px] pt-[env(safe-area-inset-top)]">
          {api.connection && <Banner banner={api.connection} />}
          {api.tab === 'camera' && <CameraHome />}
          {api.tab === 'jobs' && <JobsScreen />}
          {api.tab === 'uploads' && <UploadsScreen />}
        </div>
        <TabBar />
        {api.reading && (
          <div className="absolute inset-0 z-40 grid place-items-center bg-[var(--nc-bg)] px-8 text-center">
            <div>
              <p className="text-[20px] font-semibold">Reading photos</p>
              <p className="mt-2 text-[15px] text-[var(--nc-muted)]">
                {api.reading.done} of {api.reading.total}
              </p>
              <p className="mt-3 text-[13px] leading-snug text-[var(--nc-muted)]">
                Checking each photo’s own location. This does not use where you are standing.
              </p>
            </div>
          </div>
        )}
        {api.overlay === 'jobsites' && <JobsiteSheet />}
        {api.overlay === 'edit' && <JobsiteForm key={api.editJobsite?.id ?? 'new'} />}
        {api.overlay === 'capture' && <CaptureSession />}
        {api.overlay === 'dump' && <DumpReview />}
        {api.overlay === 'voice' && <VoiceSheet />}
        {api.overlay === 'job-folder' && <JobFolderSheet />}
        {api.toast && (
          <div
            role="status"
            className="absolute top-[max(12px,env(safe-area-inset-top))] right-4 left-4 z-50 rounded-2xl bg-[var(--nc-card-2)] px-4 py-3 text-[14px] leading-snug shadow-lg"
          >
            {api.toast}
          </div>
        )}
        <input
          ref={takeRef}
          className="file-input"
          type="file"
          accept="image/*,.heic,.heif"
          capture="environment"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void api.onTakeFiles(files)
          }}
        />
        <input
          ref={dumpRef}
          data-testid="dump-input"
          className="file-input"
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void api.onDumpFiles(files)
          }}
        />
      </div>
    </div>
  )
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="grid min-h-dvh place-items-center bg-[var(--nc-bg)] px-6 text-center text-[var(--nc-text)]">
          <div>
            <p className="text-[20px] font-semibold">Newland Cam hit a problem</p>
            <p className="mt-2 text-[14px] text-[var(--nc-muted)]">Reload the page. Queued photos stay on this phone.</p>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
