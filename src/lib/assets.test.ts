import { describe, expect, it } from 'vitest'
import { btcUnits, parseUnits, staleValue } from './assets'
import type { Pot, Tx } from '../db'

describe('placements', () => {
  it('lit une quantité de bitcoin', () => {
    expect(parseUnits('0,0123')).toBe(0.0123)
    expect(parseUnits('0.000123456789')).toBe(0.00012346)
    expect(parseUnits('abc')).toBe(0)
  })
  it('additionne la base et les achats notés', () => {
    const pot = { id: 1, units: 0.01 } as Pot
    const saves = [{ potId: 1, units: 0.002 }, { potId: 1, units: -0.001 }, { potId: 2, units: 5 }] as Tx[]
    expect(btcUnits(pot, saves)).toBeCloseTo(0.011, 8)
  })
  it('signale une valeur saisie il y a plus de 35 jours', () => {
    expect(staleValue({ asset: 'manual', valuedAt: '2026-11-01' } as Pot, '2026-12-14')).toBe(true)
    expect(staleValue({ asset: 'manual', valuedAt: '2026-12-01' } as Pot, '2026-12-14')).toBe(false)
  })
})
