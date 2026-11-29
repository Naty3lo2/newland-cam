import { Banner } from './Banner'
import { BrandHeader } from './BrandHeader'
import { CameraHome } from './CameraHome'
import { JobsScreen } from './JobsScreen'
import { UploadsScreen } from './UploadsScreen'
import { useApp } from '../state/useApp'

/** Camera, Jobs, and Uploads. The brand header stays put. The screen below scrolls. */
export function MainStage() {
  const api = useApp()
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <BrandHeader />
      <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-[18px]">
        {api.tab !== 'camera' && api.connection && <Banner banner={api.connection} />}
        {api.tab === 'camera' && <CameraHome />}
        {api.tab === 'jobs' && <JobsScreen />}
        {api.tab === 'uploads' && <UploadsScreen />}
      </div>
    </div>
  )
}
