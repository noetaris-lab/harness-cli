import { PassThrough } from 'node:stream'
import { describe, it, expect } from 'vitest'
import { FatalError } from './errors.js'
import { runRepl, type ReplHandler } from './repl.js'
import { fakeIo } from './test-support.js'

/** The SIGINT listeners added since `before` was taken. */
const added = (before: readonly Function[]): Function[] => process.listeners('SIGINT').filter((l) => !before.includes(l))

/** Resolves on the next turns of the event loop. */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

const handlers: Record<string, ReplHandler> = {
  boom: () => { throw new Error('boom') },
  ok: () => ({ text: 'ok\n', json: { type: 'ok' } }),
}

describe('runRepl', () => {
  it('reports an exception thrown inside a command as a command error and goes on', async () => {
    // arrange
    const io = fakeIo('.', undefined, { lines: ['boom', 'ok'] })

    // act
    const result = await runRepl({ io, json: false, handlers })

    // assert
    expect(io.err()).toBe('error: boom\n')
    expect(io.out()).toBe('ok\n')
    expect(result.failed).toBe(true)
  })

  it('reports it as an error line on stdout under --json', async () => {
    // arrange
    const io = fakeIo('.', undefined, { lines: ['boom', 'ok'] })

    // act
    const result = await runRepl({ io, json: true, handlers })

    // assert
    expect(io.err()).toBe('')
    expect(io.out()).toBe('{"type":"error","command":"boom","message":"boom"}\n{"type":"ok"}\n')
    expect(result.failed).toBe(true)
  })

  it('keeps one SIGINT listener for its whole life and asks onInterrupt each time', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    const stdin = new PassThrough()
    const io = fakeIo('.', undefined, { stdin, stdinIsTTY: true })
    const asked: boolean[] = []
    let release!: () => void
    let ran = 0
    const slowHandlers: Record<string, ReplHandler> = {
      wait: () => new Promise((resolve) => { release = () => resolve({ text: 'waited\n', json: {} }) }),
      ok: () => { ran++; return { text: 'ok\n', json: {} } },
    }
    const repl = runRepl({ io, json: false, handlers: slowHandlers, onInterrupt: (running) => { asked.push(running); return running ? 'stay' : 'close' } })

    // act
    stdin.write('wait\n')
    await tick()
    const during = added(before)
    for (const l of during) (l as (s: string) => void)('SIGINT')
    release()
    stdin.write('ok\n')
    await tick()
    for (const l of added(before)) (l as (s: string) => void)('SIGINT')
    await repl

    // assert
    expect(during).toHaveLength(1)
    expect(asked).toEqual([true, false])
    expect(ran).toBe(1)
    expect(io.out()).toBe('> waited\n> ok\n> ')
    expect(process.listeners('SIGINT')).toEqual(before)
  })

  it('adds no SIGINT listener on a pipe without onInterrupt', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    let during: Function[] = []
    const io = fakeIo('.', undefined, { lines: ['look'] })

    // act
    await runRepl({ io, json: false, handlers: { look: () => { during = added(before); return { text: '', json: {} } } } })

    // assert
    expect(during).toEqual([])
  })

  it('gives a handler the raw text after the command word', async () => {
    // arrange
    const io = fakeIo('.', undefined, { lines: ['  set  a  {"x": 1}  '] })
    const seen: unknown[] = []

    // act
    await runRepl({ io, json: false, handlers: { set: (args, rest) => { seen.push(args, rest); return { text: '', json: {} } } } })

    // assert
    expect(seen).toEqual([['a', '{"x":', '1}'], 'a  {"x": 1}'])
  })

  it.each([
    [false, '', 'error: debug session failed: x\n'],
    [true, '{"type":"error","command":"die","message":"debug session failed: x"}\n', ''],
  ])('reports a FatalError (json: %s), then stops and rethrows it', async (json, out, err) => {
    // arrange
    const io = fakeIo('.', undefined, { lines: ['die', 'ok'] })
    const fatal = new FatalError('debug session failed: x')

    // act
    const run = runRepl({ io, json, handlers: { ...handlers, die: () => { throw fatal } } })

    // assert
    await expect(run).rejects.toBe(fatal)
    expect(io.out()).toBe(out)
    expect(io.err()).toBe(err)
  })

  it('adds the reason of a DebugCommandError to the JSON error line', async () => {
    // arrange
    const io = fakeIo('.', undefined, { lines: ['refused', 'boom'] })
    const refused = Object.assign(new Error('next(): nope'), { name: 'DebugCommandError', reason: 'not-held' })

    // act
    await runRepl({ io, json: true, handlers: { ...handlers, refused: () => { throw refused } } })

    // assert
    expect(io.out()).toBe([
      '{"type":"error","command":"refused","message":"next(): nope","reason":"not-held"}',
      '{"type":"error","command":"boom","message":"boom"}',
      '',
    ].join('\n'))
  })
})
