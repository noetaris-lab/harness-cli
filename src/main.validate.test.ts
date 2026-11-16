import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { main } from './main.js'
import { fakeIo, tempDir, writeFiles } from './test-support.js'

async function run(source: string, args: string[] = []): Promise<{ code: number; out: string; err: string; file: string }> {
  const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': source })
  const io = fakeIo(dir)
  const code = await main(['inspect', ...args], io)
  return { code, out: io.out(), err: io.err(), file: join(dir, 'harness.config.mjs') }
}

const ALLOWED = ['agent', 'agentId', 'schema', 'sessionStore', 'traceStore', 'resources', 'version', 'close']

describe('config shape validation', () => {
  it('rejects an unknown key, naming the file, the key and the allowed keys', async () => {
    // act
    const { code, err, file } = await run(`export default { sessionstore: {} }`)

    // assert
    expect(code).toBe(2)
    expect(err).toContain(file)
    expect(err).toContain('sessionstore')
    for (const key of ALLOWED) expect(err).toContain(key)
  })

  it.each([
    ['agent', `{ agent: { id: 'a' } }`, 'function `debug`', 'object'],
    ['agent', `{ agent: { id: 1, debug() {} } }`, 'string `id`', 'object'],
    ['agentId', `{ agentId: '' }`, 'non-empty string', 'string'],
    ['schema', `{ schema: [] }`, 'plain object', 'array'],
    ['sessionStore', `{ sessionStore: { load() {} } }`, 'functions `load` and `save`', 'object'],
    ['traceStore', `{ traceStore: { append() {} } }`, 'functions `append` and `load`', 'object'],
    ['resources', `{ resources: {} }`, 'a function', 'object'],
    ['close', `{ close: 'x' }`, 'a function', 'string'],
    ['version', `{ version: '' }`, 'non-empty string', 'string'],
  ])('rejects a wrong %s: %s', async (field, value, expected, received) => {
    // act
    const { code, err, file } = await run(`export default ${value}`)

    // assert
    expect(code).toBe(2)
    expect(err).toContain(file)
    expect(err).toContain(`"${field}"`)
    expect(err).toContain(expected)
    expect(err).toContain(`received: ${received}`)
  })

  it('accepts a plain-object session store without loadHistory and reports it', async () => {
    // arrange
    const source = `export default {
      agentId: 'a',
      sessionStore: { load: async () => null, save: async () => {} },
      traceStore: { append: async () => {}, load: async () => [] },
    }`

    // act
    const text = await run(source)
    const json = await run(source, ['--json'])

    // assert
    expect(text.code).toBe(0)
    expect(text.out).toContain('session: object (loadHistory: no)')
    expect(text.out).toContain('playback: sessionStore has no loadHistory')
    expect(json.code).toBe(0)
    expect(JSON.parse(json.out).stores.session).toEqual({ name: 'object', loadHistory: false })
  })
})

describe('config shape validation — factory result', () => {
  it('rejects a factory that returns null, naming the file and what it received', async () => {
    // act
    const { code, err, file } = await run(`export default () => null`)

    // assert
    expect(code).toBe(2)
    expect(err).toContain(file)
    expect(err).toContain('received: null')
  })
})
