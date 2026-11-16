import { describe, it, expect } from 'vitest'
import { resolveRunResources } from './resources.js'
import { ConfigError } from '../errors.js'

const cli = () => {
  const controller = new AbortController()
  return { sessionId: 'from-cli', signal: controller.signal }
}

describe('resolveRunResources', () => {
  it("keeps the user's values by reference and sets the CLI's sessionId and signal", async () => {
    // arrange
    const model = { client: 'llm' }
    const owned = cli()

    // act
    const res = await resolveRunResources({ resources: () => ({ model, sessionId: 'from-user' }) }, owned)

    // assert
    expect(res['model']).toBe(model)
    expect(res['sessionId']).toBe('from-cli')
    expect(res['signal']).toBe(owned.signal)
  })

  it('rejects a resources() that returns signal', async () => {
    // act
    const result = resolveRunResources({ resources: () => ({ signal: new AbortController().signal }) }, cli())

    // assert
    await expect(result).rejects.toThrow(ConfigError)
    await expect(result).rejects.toThrow('"signal"')
  })

  it.each([['null', null], ['an array', []]])('rejects a resources() that resolves to %s', async (_label, value) => {
    // act
    const result = resolveRunResources({ resources: async () => value }, cli())

    // assert
    await expect(result).rejects.toThrow(ConfigError)
  })

  it('gives only sessionId and signal when the config has no resources', async () => {
    // arrange
    const owned = cli()

    // act
    const res = await resolveRunResources({}, owned)

    // assert
    expect(res).toEqual({ sessionId: 'from-cli', signal: owned.signal })
  })
})
