import { PassThrough } from 'node:stream'
import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { CLOSE, debug, norm, waitFor } from './debug-test-support.js'
import type { FakeIo } from './test-support.js'

/** Calls the SIGINT listeners added since `before` was taken, as a Ctrl+C would. */
function interrupt(before: readonly Function[]): number {
  const added = process.listeners('SIGINT').filter((l) => !before.includes(l))
  for (const listener of added) (listener as (signal: string) => void)('SIGINT')
  return added.length
}

/** True when the agent can run its session again: the debug session no longer fences it. */
function released(agent: { run(state: Record<string, unknown>, resources: Record<string, unknown>): PromiseLike<unknown> }): boolean {
  try {
    void agent.run({}, { sessionId: 's-1' })
    return true
  } catch {
    return false
  }
}

const NEXT_BANNER_END = 'next  search\n'

describe('debug: ending a session', () => {
  it('stops the session silently at the end of input', async () => {
    // arrange
    const built = agents.linear()

    // act
    const { code, out } = await debug(built.agent, { lines: ['next'] })

    // assert
    expect(code).toBe(0)
    expect(out.endsWith(NEXT_BANNER_END)).toBe(true)
    expect(released(built.agent)).toBe(true)
  })

  it('stops the session on quit and runs nothing after it', async () => {
    // arrange
    const built = agents.linear()

    // act
    const { code, out } = await debug(built.agent, { lines: ['quit', 'next'] })

    // assert
    expect(code).toBe(0)
    expect(norm(out)).toBe('session s-1  agent linear\nstopped: start  ·  top level  ·  run <id>\nnext  plan\n')
    expect(released(built.agent)).toBe(true)
  })

  it('ends the session with stop, and keeps the REPL for looking around', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { lines: ['next', 'stop', 'stop', 'state', 'frames'] })

    // assert
    expect(err).toBe('error: the debug session has ended\n')
    const text = norm(out)
    expect(text).toMatch(/\nended: .*  ·  run <id>\nlast  plan .*\n/)
    expect(text).toContain('scope: top level\nnotes     ["a"]\nn         1\n')
  })

  it('prompts on a terminal, and exits 1 for a failed command only on a pipe', async () => {
    // act
    const tty = await debug(agents.linear().agent, { lines: ['bogus'], stdinIsTTY: true })
    const pipe = await debug(agents.linear().agent, { lines: ['bogus'] })

    // assert
    expect(tty.out).toContain('next  plan\n> > ')
    expect(tty.code).toBe(0)
    expect(pipe.out).not.toContain('> ')
    expect(pipe.code).toBe(1)
  })

  it('on a terminal, Ctrl+C during a command stops the run and the REPL goes on', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    const events: string[] = []
    let sent = 0
    const watch = (io: FakeIo): void => {
      void waitFor(() => events.includes('plan-started'), 'plan-started').then(() => { sent = interrupt(before) }, () => {})
      void io
    }

    // act
    const { code, out } = await debug(agents.slow().agent, { lines: ['c', 'state'], stdinIsTTY: true, events, extra: CLOSE, onIo: watch })

    // assert
    expect(sent).toBe(1)
    expect(code).toBe(0)
    expect(norm(out)).toMatch(/\n> ended: .*  ·  run <id>\n/)
    expect(out).toContain('scope: top level\n')
    expect(events).toContain('close')
    expect(process.listeners('SIGINT')).toEqual(before)
  })

  it('on a terminal, Ctrl+C at the prompt leaves like quit', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    const built = agents.linear()
    const stdin = new PassThrough()
    const events: string[] = []
    let out = ''
    const watch = (io: FakeIo): void => {
      stdin.write('next\n')
      void waitFor(() => io.out().includes(NEXT_BANNER_END), 'next banner').then(() => {
        // the prompt follows the banner: wait for it, so the REPL is idle
        return waitFor(() => io.out().endsWith(`${NEXT_BANNER_END}> `), 'prompt')
      }).then(() => { out = io.out(); interrupt(before) }, () => {})
    }

    // act
    const result = await debug(built.agent, { stdin, stdinIsTTY: true, events, extra: CLOSE, onIo: watch })

    // assert
    expect(result.code).toBe(0)
    expect(result.out).toBe(out)
    expect(events).toContain('close')
    expect(released(built.agent)).toBe(true)
    expect(process.listeners('SIGINT')).toEqual(before)
  })

  it('on a pipe, Ctrl+C between commands ends the REPL and stops the session', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    const built = agents.linear()
    const stdin = new PassThrough()
    const events: string[] = []
    let out = ''
    let sent = 0
    const watch = (io: FakeIo): void => {
      stdin.write('next\n')
      void waitFor(() => io.out().endsWith(NEXT_BANNER_END), 'next banner').then(() => { out = io.out(); sent = interrupt(before) }, () => {})
    }

    // act
    const result = await debug(built.agent, { stdin, events, extra: CLOSE, onIo: watch })

    // assert
    expect(sent).toBe(1)
    expect(result.code).toBe(0)
    expect(result.out).toBe(out)
    expect(events).toContain('close')
    expect(released(built.agent)).toBe(true)
    expect(process.listeners('SIGINT')).toEqual(before)
  })

  it('on a pipe, Ctrl+C stops the run, ends the REPL and still closes the config', async () => {
    // arrange
    const before = process.listeners('SIGINT')
    const events: string[] = []
    let sent = 0
    const watch = (): void => {
      void waitFor(() => events.includes('plan-started'), 'plan-started').then(() => { sent = interrupt(before) }, () => {})
    }

    // act
    const { code, out } = await debug(agents.slow().agent, { lines: ['c', 'state'], events, extra: CLOSE, onIo: watch })

    // assert
    expect(sent).toBe(1)
    expect(code).toBe(0)
    expect(norm(out)).toMatch(/\nended: .*  ·  run <id>\n/)
    expect(out).not.toContain('scope:')
    expect(events).toContain('close')
    expect(process.listeners('SIGINT')).toEqual(before)
  })
})
