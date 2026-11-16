import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { main } from './main.js'
import { fakeIo, fixture, tempDir, writeFiles } from './test-support.js'

async function inspect(cwd: string, args: string[] = []): Promise<{ code: number; out: string; err: string }> {
  const io = fakeIo(cwd)
  const code = await main(['inspect', ...args], io)
  return { code, out: io.out(), err: io.err() }
}

describe('inspect', () => {
  it('prints what the config holds, as text', async () => {
    // act
    const { code, out } = await inspect(fixture('full'))

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      'config: harness.config.mjs (js, object)',
      'agent: notes',
      'agentId: -',
      'schema: 2 keys: notes*, done (* has reduce)',
      'session: InMemorySessionStore (loadHistory: yes)',
      'trace: LocalFileTraceStore',
      'resources: model, observer',
      'version: abc123',
      'debug: ready',
      'playback: ready',
      '',
    ].join('\n'))
  })

  it('prints one JSON line with the full shape under --json', async () => {
    // act
    const { code, out } = await inspect(fixture('full'), ['--json'])

    // assert
    expect(code).toBe(0)
    expect(out.endsWith('\n')).toBe(true)
    expect(out.trimEnd().split('\n')).toHaveLength(1)
    expect(JSON.parse(out)).toEqual({
      config: { path: join(fixture('full'), 'harness.config.mjs'), kind: 'js', form: 'object' },
      agent: { id: 'notes' },
      agentId: null,
      schema: { keys: ['notes', 'done'], reduce: ['notes'] },
      stores: {
        session: { name: 'InMemorySessionStore', loadHistory: true },
        trace: { name: 'LocalFileTraceStore' },
      },
      resources: ['model', 'observer'],
      version: 'abc123',
      ready: { debug: true, playback: true },
    })
  })

  it('reports null for every absent field and exits 0 for an empty config', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': 'export default {}' })

    // act
    const { code, out } = await inspect(dir, ['--json'])

    // assert
    expect(code).toBe(0)
    expect(JSON.parse(out)).toEqual({
      config: { path: join(dir, 'harness.config.mjs'), kind: 'js', form: 'object' },
      agent: null,
      agentId: null,
      schema: null,
      stores: { session: null, trace: null },
      resources: null,
      version: null,
      ready: { debug: 'missing agent', playback: 'missing sessionStore' },
    })
  })

  it('never prints resource values', async () => {
    // act
    const text = await inspect(fixture('full'))
    const json = await inspect(fixture('full'), ['--json'])

    // assert
    expect(text.out).toContain('model')
    expect(text.out + text.err + json.out + json.err).not.toContain('sk-SECRET')
  })

  it('takes the playback agent id from --agent, then agent.id, then agentId', async () => {
    // arrange
    const stores = `
      import { InMemorySessionStore } from '@noetaris/harness-store'
      import { InMemoryTraceStore } from '@noetaris/harness-recorder'
      const stores = { sessionStore: new InMemorySessionStore(), traceStore: new InMemoryTraceStore() }`
    const dir = await writeFiles(await tempDir(), {
      'none.mjs': `${stores}\nexport default { ...stores }`,
      'with-id.mjs': `${stores}\nexport default { ...stores, agentId: 'y' }`,
    })

    // act
    const none = JSON.parse((await inspect(dir, ['none.mjs', '--json'])).out)
    const flag = JSON.parse((await inspect(dir, ['none.mjs', '--json', '--agent', 'x'])).out)
    const field = JSON.parse((await inspect(dir, ['with-id.mjs', '--json'])).out)

    // assert
    expect(none.ready.playback).toEqual(expect.stringContaining('agentId'))
    expect(flag.ready.playback).toBe(true)
    expect(field.ready.playback).toBe(true)
  })
})

describe('inspect — empty resources', () => {
  it('shows (none) when resources() returns no keys', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': 'export default { resources: () => ({}) }' })

    // act
    const { code, out } = await inspect(dir)

    // assert
    expect(code).toBe(0)
    expect(out).toContain('resources: (none)\n')
  })
})
