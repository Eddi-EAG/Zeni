import { describe, expect, it } from 'vitest'
import { newer } from './update'

describe('nouvelle version', () => {
  it('compare le numéro de compilation', () => {
    expect(newer('v1.0.12', 11)).toBe(true)
    expect(newer('v1.0.12', 12)).toBe(false)
    expect(newer('v1.0.9', 12)).toBe(false)
    expect(newer('n’importe quoi', 3)).toBe(false)
  })
})
