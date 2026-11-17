import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { CLOSE, debug, fakeAgent, norm, SESSION } from './debug-test-support.js'
import { main } from './main.js'
import { fakeIo, tempDir, writeFiles } from './test-support.js'

describe('debug: opening a session', () => {
  it('refuses --input together with --input-file, before loading the config', async () => {
    // arrange
    const events: string[] = []

    // act
    const { code, err } = await debug(agents.linear().agent, { args: ['--input', '{}', '--input-file', 'x.json'], events, extra: CLOSE })

    // assert
    expect(code).toBe(2)
    expect(err).toMatch(/^error: --input and --input-file can't be used together\n\nUsage: harness/)
    expect(events.filter((e) => e !== 'stderr')).toEqual([])
  })

  it.each([
    ['nope', /^error: --input is not JSON: /],
    ['[1]', /^error: --input must be a JSON object; received: array\n/],
    ['null', /^error: --input must be a JSON object; received: null\n/],
    ['3', /^error: --input must be a JSON object; received: number\n/],
  ])('refuses --input %s', async (text, message) => {
    // act
    const { code, err } = await debug(agents.linear().agent, { args: ['--input', text] })

    // assert
    expect(code).toBe(2)
    expect(err).toMatch(message)
  })

  it('reports a missing or broken --input-file', async () => {
    // arrange
    const missing = await debug(agents.linear().agent, { args: ['--input-file', 'missing.json'] })
    const dir = await tempDir()
    await writeFile(join(dir, 'bad.json'), '{')
    const io = fakeIo(dir)
    ;(globalThis as { __cliDebug?: unknown }).__cliDebug = agents.linear().agent
    await writeFiles(dir, { 'harness.config.mjs': 'export default () => ({ agent: globalThis.__cliDebug })\n' })

    // act
    const code = await main(['debug', '--input-file', 'bad.json'], io)

    // assert
    expect(missing.code).toBe(2)
    expect(missing.err).toMatch(/^error: --input-file: cannot read missing\.json: /)
    expect(code).toBe(2)
    expect(io.err()).toMatch(/^error: --input-file is not JSON: /)
  })

  it('starts the run from --input or --input-file', async () => {
    // arrange
    const dir = await tempDir()
    await writeFile(join(dir, 'in.json'), '{"q":"hi"}')
    ;(globalThis as { __cliDebug?: unknown }).__cliDebug = agents.linear().agent
    await writeFiles(dir, { 'harness.config.mjs': 'export default () => ({ agent: globalThis.__cliDebug })\n' })
    const io = fakeIo(dir, undefined, { lines: ['state'] })
    const expected = 'scope: top level\nq         "hi"\n'

    // act
    const inline = await debug(agents.linear().agent, { args: ['--input', '{"q":"hi"}'], lines: ['state'] })
    const code = await main(['debug', '--input-file', 'in.json'], io)

    // assert
    expect(inline.code).toBe(0)
    expect(inline.out.endsWith(expected)).toBe(true)
    expect(code).toBe(0)
    expect(io.out().endsWith(expected)).toBe(true)
  })

  it('starts from an empty state without an input flag', async () => {
    // act
    const { code, out } = await debug(agents.linear().agent, { lines: ['state'] })

    // assert
    expect(code).toBe(0)
    expect(out.endsWith('scope: top level\n(empty)\n')).toBe(true)
  })

  it('needs an agent in the config, and still closes it', async () => {
    // arrange
    const events: string[] = []

    // act
    const { code, err } = await debug(undefined, { extra: CLOSE, events })

    // assert
    expect(code).toBe(2)
    expect(err).toMatch(/^error: .*harness\.config\.mjs: debug: missing agent\n$/)
    expect(events).toContain('close')
  })

  it('refuses --agent, which debug does not use', async () => {
    // act
    const { code, err } = await debug(agents.linear().agent, { args: ['--agent', 'x'] })

    // assert
    expect(code).toBe(2)
    expect(err).toMatch(/^error: --agent is not used by debug\n/)
  })

  it('passes the config resources to the run, and exits 1 when the run cannot start', async () => {
    // arrange
    const events: string[] = []

    // act
    const ok = await debug(agents.withSlot().agent, { extra: `resources: () => ({ model: 'm' })`, lines: ['c', 'state after model'] })
    const missing = await debug(agents.withSlot().agent, { extra: CLOSE, events })

    // assert
    expect(ok.code).toBe(0)
    expect(ok.out).toContain('ended: done')
    expect(ok.out.endsWith('"m"\n')).toBe(true)
    expect(missing.code).toBe(1)
    expect(missing.err).toMatch(/^error: .*runtime slot "model" was not provided/)
    expect(events).toContain('close')
  })

  it('runs under the --session id, even when resources() returns another one', async () => {
    // arrange
    const built = agents.linear()

    // act
    const { code, out } = await debug(built.agent, { extra: `resources: () => ({ sessionId: 'other' })`, lines: ['c'] })

    // assert
    expect(code).toBe(0)
    expect(out.startsWith(`session ${SESSION}  agent linear\n`)).toBe(true)
    expect(await built.store.load('linear', SESSION)).not.toBeNull()
    expect(await built.store.load('linear', 'other')).toBeNull()
  })

  it('generates a session id without --session', async () => {
    // act
    const { code, out } = await debug(agents.linear().agent, { args: [] })

    // assert
    expect(code).toBe(0)
    expect(out).toMatch(/^session [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  agent linear\n/)
  })

  it('prints the session line and the start stop', async () => {
    // act
    const { code, out, err } = await debug(agents.linear().agent)

    // assert
    expect(code).toBe(0)
    expect(err).toBe('')
    expect(norm(out)).toBe([
      'session s-1  agent linear',
      'stopped: start  ·  top level  ·  run <id>',
      'next  plan',
      '',
    ].join('\n'))
  })

  it('exits 1 when the session fails to start', async () => {
    // arrange
    const events: string[] = []
    const fake = fakeAgent({ startError: new Error('disk gone') })

    // act
    const { code, out, err } = await debug(fake.agent, { extra: CLOSE, events })

    // assert
    expect(code).toBe(1)
    expect(out).toBe('')
    expect(err).toBe('error: disk gone\n')
    expect(events).toContain('close')
  })

  it('lists the debug command and its flags in --help', async () => {
    // arrange
    const io = fakeIo('.')

    // act
    const code = await main(['--help'], io)

    // assert
    expect(code).toBe(0)
    expect(io.out()).toMatch(/^ {2}debug \[config\]/m)
    expect(io.out()).toMatch(/^ {2}--input <json>/m)
    expect(io.out()).toMatch(/^ {2}--input-file <path>/m)
  })
})
