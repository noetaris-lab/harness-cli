import { describe, it, expect } from 'vitest'
import { runRepl, type ReplHandler } from './repl.js'
import { fakeIo } from './test-support.js'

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
})
