import { describe, it, expect } from 'vitest'
import * as sessions from './playback-sessions.js'
import { load, playback, row, summary } from './playback-test-support.js'

const CLOSE = `close: () => { globalThis.__cliTest.push('close') }`
/** A notes reducer that fails on the second step's update, so the playback warns at step 1. */
const THROWING_SCHEMA = `schema: { notes: { reduce: (a, b) => { if (b.includes('b')) throw new Error('bad b'); return [...(a ?? []), ...b] } } }`

describe('playback: the REPL', () => {
  it('lists the warnings of one step with "warnings <i>"', async () => {
    // arrange
    const warning = '  reducer-error         run 0, #1: reducer of "notes" threw: bad b'

    // act
    const { code, out } = await playback(await sessions.linear(), { extra: THROWING_SCHEMA, lines: ['warnings 1', 'warnings 0'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(1, 3),
      'warnings (1):',
      warning,
      'warnings (1):',
      warning,
      '(no warnings)',
      '',
    ].join('\n'))
  })

  it('lists every command in help', async () => {
    // act
    const { out } = await playback(await sessions.linear(), { lines: ['help'] })

    // assert
    const lines = out.split('\n')
    for (const name of ['runs', 'steps', 'show', 'next', 'prev', 'goto', 'state', 'update', 'warnings', 'help', 'quit']) {
      expect(lines.some((line) => line.startsWith(`  ${name}`)), name).toBe(true)
    }
  })

  it('ignores blank lines, trims spaces, and goes on after an unknown command', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { out, err } = await playback(session, { lines: ['', '   ', '  next  ', 'bogus', 'prev'] })

    // assert
    expect(out).toBe([summary(1, 3), row(pb, '> ', 1, 'search'), row(pb, '> ', 0, 'plan'), ''].join('\n'))
    expect(err).toBe('error: unknown command "bogus"\n')
  })

  it('prompts only when stdin is a terminal', async () => {
    // arrange
    const session = await sessions.linear()
    const header = `run 0  ${(await load(session)).runs[0]!.runId}  record  version abc123  end: done`

    // act
    const tty = await playback(session, { lines: ['runs'], stdinIsTTY: true })
    const pipe = await playback(session, { lines: ['runs'] })

    // assert
    expect(tty.out.startsWith(`${summary(1, 3)}\n> ${header}\n> `)).toBe(true)
    expect(pipe.out).toBe(`${summary(1, 3)}\n${header}\n`)
  })

  it('stops at quit, and closes the config after the last output', async () => {
    // arrange
    const events: string[] = []

    // act
    const { code, out } = await playback(await sessions.linear(), { extra: CLOSE, lines: ['quit', 'runs'], events })

    // assert
    expect(code).toBe(0)
    expect(out).toBe(`${summary(1, 3)}\n`)
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
    expect(events.at(-1)).toBe('close')
  })

  it('stops at the end of input, and closes the config after the last output', async () => {
    // arrange
    const events: string[] = []

    // act
    const { code } = await playback(await sessions.linear(), { extra: CLOSE, lines: ['runs'], events })

    // assert
    expect(code).toBe(0)
    expect(events).toContain('stdout')
    expect(events.at(-1)).toBe('close')
  })

  it.each([
    ['exits 1 on a pipe when a command failed', ['runs', 'bogus'], false, 1],
    ['exits 0 on a pipe when every command worked', ['runs'], false, 0],
    ['exits 0 on a terminal even when a command failed', ['bogus'], true, 0],
  ] as const)('%s', async (_label, lines, stdinIsTTY, expected) => {
    // act
    const { code } = await playback(await sessions.linear(), { lines, stdinIsTTY })

    // assert
    expect(code).toBe(expected)
  })

  it('rejects a bad step index in "warnings <i>" even when there are no warnings', async () => {
    // act
    const { code, err } = await playback(await sessions.linear(), { lines: ['warnings 99', 'warnings x'] })

    // assert
    expect(err).toBe('error: no step 99: the session has 3 steps\nerror: not a step index: "x"\n')
    expect(code).toBe(1)
  })
})
