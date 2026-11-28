import { describe, expect, it } from 'vitest'
import { noteFileText } from './driveMeta'
import { buildNoteFilename, formatNoteStamp, formatNoteWhen } from './filename'
import {
  buildJobName,
  currentJobMonth,
  findSimilarJob,
  parseJobName,
} from './jobName'

describe('job name builder', () => {
  it('builds the office name and parses it back', () => {
    const name = buildJobName({ month: '2026-11', client: 'Bodkin', street: '616 Sunset Dr', type: 'ADU' })
    expect(name).toBe('2026-11 Bodkin - 616 Sunset Dr - ADU')
    expect(parseJobName(name)).toEqual({ month: '2026-11', client: 'Bodkin', street: '616 Sunset Dr', type: 'ADU' })
    expect(currentJobMonth(new Date('2026-11-28T12:00:00'))).toBe('2026-11')
  })

  it('warns when a name is nearly the same job', () => {
    const existing = [
      { id: 'a', name: '2026-11 Bodkin - 616 Sunset Dr - ADU' },
      { id: 'b', name: '2026-04 Nguyen - 10 Oak St - Kitchen' },
    ]
    expect(findSimilarJob('2026-11 Bodkin - 616 Sunset Dr - ADU', existing, null)?.exact).toBe(true)
    const near = findSimilarJob('2026-10 Bodkin - 616 Sunset Dr - ADU', existing, null)
    expect(near?.exact).toBe(false)
    expect(near?.id).toBe('a')
    expect(findSimilarJob('2026-11 Bodkin - 616 Sunset Dr - ADU', existing, 'a')).toBeNull()
    expect(findSimilarJob('2026-11 Alvarez - 900 Pine Ave - Bathroom', existing, null)).toBeNull()
  })
})

describe('note type filenames', () => {
  it('puts the type on the first line and in the filename', () => {
    const stamp = formatNoteStamp(new Date(2026, 10, 24, 9, 0, 30))
    expect(stamp).toBe('20261124-0900')
    expect(buildNoteFilename(stamp, 'site-walk')).toBe('20261124-0900_site-walk.txt')
    expect(formatNoteWhen(new Date(2026, 10, 27, 17, 40))).toBe('2026-11-27 5:40 PM')
    expect(formatNoteWhen(new Date(2026, 10, 27, 0, 5))).toBe('2026-11-27 12:05 AM')
    const file = noteFileText({
      jobsiteName: '2026-11 Bodkin - 616 Sunset Dr - ADU',
      capturedAtLocal: '2026:11:27 17:40:00',
      whenLabel: '2026-11-27 5:40 PM',
      text: 'North wall is open.',
      noteTypeLabel: 'Site walk',
    })
    expect(file.startsWith('Site walk — 2026-11-27 5:40 PM — 2026-11 Bodkin - 616 Sunset Dr - ADU\n\nNorth wall is open.')).toBe(true)
    expect(file.includes('Newland Cam jobsite note')).toBe(false)
  })
})
