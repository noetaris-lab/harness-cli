import { describe, it, expect } from 'vitest'
import { defineConfig } from './index.js'

describe('defineConfig', () => {
  it('returns its argument unchanged, object or factory', () => {
    // arrange
    const config = { agentId: 'a' }
    const factory = () => config

    // act / assert
    expect(defineConfig(config)).toBe(config)
    expect(defineConfig(factory)).toBe(factory)
  })
})
