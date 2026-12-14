import { describe, expect, it } from 'vitest'
import { eur0, parseAmount } from './money'

describe('montants', () => {
  it('lit les montants écrits à la française', () => {
    expect(parseAmount('12,50')).toBe(1250)
    expect(parseAmount('1.234,56')).toBe(123456)
    expect(parseAmount('1 234,56 €')).toBe(123456)
    expect(parseAmount('12.5')).toBe(1250)
    expect(parseAmount('abc')).toBe(0)
  })
  it('arrondit le reste vers le bas, sans « -0 € »', () => {
    expect(eur0(40)).not.toContain('-')
    expect(eur0(131750)).toMatch(/^1\D317/)
  })
})
