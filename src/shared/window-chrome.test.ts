import { describe, expect, it } from 'vitest'
import { macTrafficLightPosition, parseDarwinMajor, TITLEBAR_HEIGHT } from './window-chrome'

describe('macTrafficLightPosition', () => {
  it('centers 16 px buttons before macOS 26', () => {
    expect(macTrafficLightPosition(TITLEBAR_HEIGHT, 24)).toEqual({ x: 11, y: 10 })
  })

  it('centers 14 px buttons on macOS 26 (Tahoe) and newer', () => {
    expect(macTrafficLightPosition(TITLEBAR_HEIGHT, 25)).toEqual({ x: 12, y: 11 })
    expect(macTrafficLightPosition(TITLEBAR_HEIGHT, 26)).toEqual({ x: 12, y: 11 })
  })

  it("matches VS Code's placement for its 35 px title bar", () => {
    expect(macTrafficLightPosition(35, 24)).toEqual({ x: 10, y: 9 })
    expect(macTrafficLightPosition(35, 25)).toEqual({ x: 11, y: 10 })
  })
})

describe('parseDarwinMajor', () => {
  it('reads the major kernel version', () => {
    expect(parseDarwinMajor('24.6.0')).toBe(24)
    expect(parseDarwinMajor('25.0.0')).toBe(25)
  })

  it('falls back to 0 for unparseable input', () => {
    expect(parseDarwinMajor('')).toBe(0)
    expect(parseDarwinMajor('unknown')).toBe(0)
  })
})
