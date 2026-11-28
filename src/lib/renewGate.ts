type RenewGate = {
  recording: boolean
  unsavedNote: boolean
  unsavedForm: boolean
}

let gate: RenewGate = { recording: false, unsavedNote: false, unsavedForm: false }
const resumed = new Set<() => void>()
const flushers = new Set<() => Promise<void>>()

function blocked(value: RenewGate): boolean {
  return value.recording || value.unsavedNote || value.unsavedForm
}

export function setRenewBlock(partial: Partial<RenewGate>): void {
  const wasBlocked = blocked(gate)
  gate = { ...gate, ...partial }
  if (wasBlocked && !blocked(gate)) {
    for (const listener of resumed) listener()
  }
}

export function readRenewGate(): { recording: boolean; unsavedText: boolean } {
  return { recording: gate.recording, unsavedText: gate.unsavedNote || gate.unsavedForm }
}

export function subscribeRenewResume(listener: () => void): () => void {
  resumed.add(listener)
  return () => resumed.delete(listener)
}

export function registerRenewFlush(flush: () => Promise<void>): () => void {
  flushers.add(flush)
  return () => flushers.delete(flush)
}

export async function flushRenewWork(): Promise<void> {
  await Promise.all([...flushers].map((flush) => flush().catch(() => undefined)))
}
