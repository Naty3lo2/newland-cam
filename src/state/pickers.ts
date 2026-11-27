export type Pickers = {
  take: () => void
  dump: () => void
}

let pickers: Pickers = {
  take: () => undefined,
  dump: () => undefined,
}

export function registerPickers(next: Pickers): void {
  pickers = next
}

export function openTakePicker(): void {
  pickers.take()
}

export function openDumpPicker(): void {
  pickers.dump()
}
