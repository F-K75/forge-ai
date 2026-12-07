import { describe, it, expect } from 'vitest'
import { DOCK_WINDOWS, MIN_DOCK_ZOOM, assembleState, dockZoom } from './signature'

describe('assemble act', () => {
  it('docks the composer before the last window lands, and every window by the end of the schedule', () => {
    const atEnd = assembleState(DOCK_WINDOWS[DOCK_WINDOWS.length - 1][1])
    expect(atEnd.docked).toBe(DOCK_WINDOWS.length)
    expect(atEnd.dock).toBe(1)
    expect(assembleState(0).docked).toBe(0)
  })

  it('zooms the workspace only as far as it must to fit', () => {
    expect(dockZoom(800, 600)).toBe(1)
    expect(dockZoom(513, 650)).toBe(0.78)
    expect(dockZoom(100, 1000)).toBe(MIN_DOCK_ZOOM)
    expect(dockZoom(100, 1000, 0.86)).toBe(0.86)
    expect(dockZoom(0, 600)).toBe(1)
  })
})
