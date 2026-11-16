import { describe, it, expect } from 'vitest'
import { main } from './main.js'
import * as sessions from './playback-sessions.js'
import { jsonLines, load, playback, summary } from './playback-test-support.js'
import { fakeIo, fixture } from './test-support.js'

const CLOSE = `close: () => { globalThis.__cliTest.push('close') }`
const EMPTY_HINT = "(an in-memory trace store can't be read from another process)"

describe('playback: opening a session', () => {
  it('exits 2 with usage when --session is missing, before loading the config', async () => {
    // arrange
    const events: string[] = []

    // act
    const { code, err } = await playback(await sessions.linear(), {
      args: [],
      extra: `version: (globalThis.__cliTest.push('factory'), 'v')`,
      events,
    })

    // assert
    expect(code).toBe(2)
    expect(err).toContain('error: missing --session')
    expect(err).toContain('Usage')
    expect(events).not.toContain('factory')
  })

  it('exits 2 with usage when inspect is given --session', async () => {
    // arrange
    const io = fakeIo(fixture('full'))

    // act
    const code = await main(['inspect', '--session', 'x'], io)

    // assert
    expect(code).toBe(2)
    expect(io.err()).toContain('error: --session is not used by inspect')
    expect(io.err()).toContain('Usage')
  })

  it.each([
    ['sessionStore', 'sessionStore: undefined', 'missing sessionStore'],
    ['traceStore', 'traceStore: undefined', 'missing traceStore'],
    ['agentId', 'agentId: undefined', 'missing agentId (set agent or agentId in the config, or pass --agent)'],
  ])('exits 2 naming the file and the field when %s is missing, and still closes', async (_field, extra, reason) => {
    // arrange
    const events: string[] = []

    // act
    const { code, err } = await playback(await sessions.linear(), { extra: `${extra}, ${CLOSE}`, events })

    // assert
    expect(code).toBe(2)
    expect(err).toMatch(new RegExp(`harness\\.config\\.mjs: playback: ${reason.replace(/[()]/g, '\\$&')}\\n$`))
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
  })

  it("reports the playback API's own error for a session store without loadHistory", async () => {
    // arrange
    const events: string[] = []
    const store = `{ load: (...a) => globalThis.__cliPlayback.sessionStore.load(...a), save: (...a) => globalThis.__cliPlayback.sessionStore.save(...a) }`

    // act
    const { code, err } = await playback(await sessions.linear(), { extra: `sessionStore: ${store}, ${CLOSE}`, events })

    // assert
    expect(code).toBe(2)
    expect(err).toContain('harness.config.mjs: playback needs a session store with loadHistory')
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
  })

  it('exits 1 when a store throws, and still closes', async () => {
    // arrange
    const events: string[] = []
    const traces = `{ append: async () => {}, load: async () => { throw new Error('disk gone') } }`

    // act
    const { code, err } = await playback(await sessions.linear(), { extra: `traceStore: ${traces}, ${CLOSE}`, events })

    // assert
    expect(code).toBe(1)
    expect(err).toBe('error: disk gone\n')
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
  })

  it('exits 1 on a session with no records, without starting the REPL', async () => {
    // act
    const { code, out, err } = await playback(await sessions.empty(), { lines: ['runs'] })

    // assert
    expect(code).toBe(1)
    expect(err).toBe(`error: no records for session s-42 of agent notes ${EMPTY_HINT}\n`)
    expect(out).toBe('')
  })

  it('opens a session that only the session store knows, and says why there are no steps', async () => {
    // arrange
    const session = await sessions.storeOnly()
    const pb = await load(session)

    // act
    const { code, out, err } = await playback(session, { lines: ['runs', 'show'] })

    // assert
    expect(out).toBe([
      summary(1, 0),
      `no trace records for session s-42 of agent notes ${EMPTY_HINT}; showing session-store runs only`,
      `run 0  ${pb.runs[0]!.runId}  (not traced)`,
      '',
    ].join('\n'))
    expect(err).toBe('error: no steps in this session\n')
    expect(code).toBe(1)
  })

  it('marks a session with no trace records in the JSON session line', async () => {
    // act
    const { code, out } = await playback(await sessions.storeOnly(), { args: ['--session', 's-42', '--json'] })

    // assert
    expect(code).toBe(0)
    expect(jsonLines(out)).toEqual([
      { type: 'session', sessionId: 's-42', agentId: 'notes', runs: 1, steps: 0, traced: false, warnings: [] },
    ])
  })

  it('reports a version mismatch in the opening summary', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { code, out } = await playback(session, { extra: `version: 'def456'` })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(1, 3),
      'warnings (1):',
      `  version-mismatch      run 0: run ${pb.runs[0]!.runId} was recorded with version abc123, playback version is def456`,
      '',
    ].join('\n'))
  })

  it('checks no version when the config has none', async () => {
    // act
    const { code, out } = await playback(await sessions.linear())

    // assert
    expect(code).toBe(0)
    expect(out).toBe(`${summary(1, 3)}\n`)
  })

  it('takes the agent id from --agent before the config', async () => {
    // arrange
    const session = await sessions.linear()

    // act
    const fromConfig = await playback(session, { extra: `agentId: 'other'` })
    const fromFlag = await playback(session, { extra: `agentId: 'other'`, args: ['--session', 's-42', '--agent', 'notes'] })

    // assert
    expect(fromConfig.code).toBe(1)
    expect(fromConfig.err).toContain('no records for session s-42 of agent other')
    expect(fromFlag.code).toBe(0)
    expect(fromFlag.out).toBe(`${summary(1, 3)}\n`)
  })

  it('never calls resources()', async () => {
    // arrange
    const events: string[] = []
    const resources = `resources: () => { globalThis.__cliTest.push('resources'); throw new Error('no resources here') }`

    // act
    const { code, err } = await playback(await sessions.linear(), { extra: resources, lines: ['runs'], events })

    // assert
    expect(code).toBe(0)
    expect(err).toBe('')
    expect(events).not.toContain('resources')
  })

  it('lists the first 10 warnings when opening and all of them on "warnings"', async () => {
    // arrange
    const gap = '  gap                   records are missing here (dropped or lost by the recorder)'

    // act
    const { code, out } = await playback(await sessions.gapped(12), { lines: ['warnings'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(1, 3),
      'warnings (12):',
      ...Array.from({ length: 10 }, () => gap),
      '  … 2 more, type "warnings"',
      'warnings (12):',
      ...Array.from({ length: 12 }, () => gap),
      '',
    ].join('\n'))
  })

  it('puts every warning in the JSON session line', async () => {
    // act
    const { out } = await playback(await sessions.gapped(12), { args: ['--session', 's-42', '--json'] })

    // assert
    const [session] = jsonLines(out)
    expect(session!['warnings']).toHaveLength(12)
  })
})
