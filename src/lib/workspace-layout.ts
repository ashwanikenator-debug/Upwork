export type WorkspaceLayout = { menuHidden: boolean; detailsHidden: boolean; listWidth: number; detailsWidth: number }
export const DEFAULT_LAYOUT: WorkspaceLayout = { menuHidden: false, detailsHidden: false, listWidth: 336, detailsWidth: 320 }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function readWorkspaceLayout(raw: string | null): WorkspaceLayout {
  try {
    const value = JSON.parse(raw ?? '{}')
    const width = (n: unknown, fallback: number, min: number, max: number) =>
      typeof n === 'number' && Number.isFinite(n) ? clamp(n, min, max) : fallback
    return {
      menuHidden: value.menuHidden === true,
      detailsHidden: value.detailsHidden === true,
      listWidth: width(value.listWidth, 336, 280, 560),
      detailsWidth: width(value.detailsWidth, 320, 240, 440),
    }
  } catch { return { ...DEFAULT_LAYOUT } }
}

/** Keep at least 320px for reading/replying as the window or menu changes. */
export function fitWorkspace(layout: WorkspaceLayout, width: number, detailsVisible: boolean) {
  const available = width > 0 ? width : 1200
  const detailsWidth = detailsVisible && !layout.detailsHidden ? clamp(layout.detailsWidth, 240, Math.max(240, Math.min(440, available - 600))) : 0
  const listMax = Math.max(280, Math.min(560, available - detailsWidth - 320))
  const listWidth = clamp(layout.listWidth, 280, listMax)
  const detailsMax = Math.max(240, Math.min(440, available - listWidth - 320))
  return { listWidth, detailsWidth, listMax, detailsMax }
}
