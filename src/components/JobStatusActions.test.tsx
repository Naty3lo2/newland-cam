/**
 * @vitest-environment happy-dom
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobStatus } from '../lib/jobFolderMeta'
import { JobStatusActions } from './JobStatusActions'

describe('JobStatusActions', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const style = document.createElement('style')
    style.textContent = 'button:disabled { opacity: 0.4; } .job-status-action:disabled { opacity: 1; color: inherit; }'
    document.head.appendChild(style)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    host.remove()
  })

  async function render(status: JobStatus, onChange: (next: JobStatus) => Promise<void>) {
    await act(async () => {
      root.render(<JobStatusActions status={status} onChange={onChange} />)
    })
  }

  function button(testId: string): HTMLButtonElement {
    const found = host.querySelector(`[data-testid="${testId}"]`)
    if (!(found instanceof HTMLButtonElement)) throw new Error(`missing ${testId}`)
    return found
  }

  function tap(target: HTMLButtonElement) {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }

  function heldSave() {
    let finish: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    return { finish, gate, onChange: vi.fn(() => gate) }
  }

  it('shows Archiving… only on Archive, and a second tap does nothing', async () => {
    const save = heldSave()
    await render('active', save.onChange)

    const group = host.querySelector('[data-testid="job-status-actions"]')
    expect(group?.tagName).toBe('DIV')
    expect(group?.className ?? '').not.toContain('pressable')
    expect(group?.querySelectorAll('button')).toHaveLength(2)

    await act(async () => {
      tap(button('archive-jobsite'))
      tap(button('archive-jobsite'))
      tap(button('hide-jobsite'))
    })

    const archive = button('archive-jobsite')
    const hide = button('hide-jobsite')
    expect(archive.textContent).toBe('Archiving…')
    expect(archive.getAttribute('data-state')).toBe('working')
    expect(archive.getAttribute('aria-busy')).toBe('true')
    expect(archive.disabled).toBe(true)
    expect(archive.className).not.toContain('opacity-50')
    expect(archive.className).not.toContain('pressable')

    expect(hide.textContent).toBe('Hide from app')
    expect(hide.getAttribute('data-state')).toBe('unavailable')
    expect(hide.getAttribute('aria-busy')).not.toBe('true')
    expect(hide.disabled).toBe(true)
    expect(hide.className).not.toContain('pressable')
    expect(hide.className).not.toContain('opacity-50')
    expect(hide.className).toContain('job-status-action')
    expect(getComputedStyle(archive).opacity).toBe('1')
    expect(getComputedStyle(hide).opacity).toBe('1')

    expect(save.onChange).toHaveBeenCalledTimes(1)
    expect(save.onChange).toHaveBeenCalledWith('archived')

    await act(async () => {
      tap(archive)
      tap(hide)
    })
    expect(save.onChange).toHaveBeenCalledTimes(1)

    await act(async () => {
      save.finish()
      await save.gate
    })
    expect(button('archive-jobsite').textContent).toBe('Archive jobsite')
    expect(button('archive-jobsite').disabled).toBe(false)
    expect(button('hide-jobsite').textContent).toBe('Hide from app')
    expect(button('hide-jobsite').getAttribute('data-state')).toBe('ready')
    expect(button('hide-jobsite').disabled).toBe(false)
  })

  it('shows Hiding… only on Hide, and a second tap does nothing', async () => {
    const save = heldSave()
    await render('active', save.onChange)

    await act(async () => {
      tap(button('hide-jobsite'))
      tap(button('hide-jobsite'))
      tap(button('archive-jobsite'))
    })

    const hide = button('hide-jobsite')
    const archive = button('archive-jobsite')
    expect(hide.textContent).toBe('Hiding…')
    expect(hide.getAttribute('data-state')).toBe('working')
    expect(hide.getAttribute('aria-busy')).toBe('true')
    expect(archive.textContent).toBe('Archive jobsite')
    expect(archive.getAttribute('data-state')).toBe('unavailable')
    expect(archive.getAttribute('aria-busy')).not.toBe('true')
    expect(archive.className).not.toContain('pressable')
    expect(archive.className).not.toContain('opacity-50')
    expect(save.onChange).toHaveBeenCalledTimes(1)
    expect(save.onChange).toHaveBeenCalledWith('hidden')

    await act(async () => {
      tap(hide)
      tap(archive)
    })
    expect(save.onChange).toHaveBeenCalledTimes(1)
  })

  it('shows Restoring… on Restore and ignores a second tap', async () => {
    const save = heldSave()
    await render('archived', save.onChange)
    expect(host.querySelector('[data-testid="archive-jobsite"]')).toBeNull()
    expect(host.querySelector('[data-testid="hide-jobsite"]')).toBeNull()

    await act(async () => {
      tap(button('restore-jobsite'))
      tap(button('restore-jobsite'))
    })

    expect(button('restore-jobsite').textContent).toBe('Restoring…')
    expect(button('restore-jobsite').getAttribute('data-state')).toBe('working')
    expect(button('restore-jobsite').className).not.toContain('opacity-50')
    expect(save.onChange).toHaveBeenCalledTimes(1)
    expect(save.onChange).toHaveBeenCalledWith('active')
  })

  it('shows Unhiding… on Unhide and ignores a second tap', async () => {
    const save = heldSave()
    await render('hidden', save.onChange)

    await act(async () => {
      tap(button('unhide-jobsite'))
      tap(button('unhide-jobsite'))
    })

    expect(button('unhide-jobsite').textContent).toBe('Unhiding…')
    expect(button('unhide-jobsite').getAttribute('data-state')).toBe('working')
    expect(button('unhide-jobsite').className).not.toContain('opacity-50')
    expect(save.onChange).toHaveBeenCalledTimes(1)
    expect(save.onChange).toHaveBeenCalledWith('active')
  })
})