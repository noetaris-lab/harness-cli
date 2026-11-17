import { describe, it, expect } from 'vitest'
import { CLOSE, debug, fakeAgent } from './debug-test-support.js'

const OPEN = 'session s-1  agent fake\nstopped: start  ·  top level  ·  run r-1\nnext  plan\n'
const JSON_ARGS = ['--session', 's-1', '--json']

describe('debug: when the run itself fails', () => {
  it('reports a failure during a command once, ends the REPL and exits 1', async () => {
    // arrange
    const fake = fakeAgent({ failOnNext: new Error('disk gone') })
    const events: string[] = []

    // act
    const { code, out, err } = await debug(fake.agent, { lines: ['next', 'frames'], events, extra: CLOSE })

    // assert
    expect(code).toBe(1)
    expect(err).toBe('error: debug session failed: disk gone\n')
    expect(out).toBe(OPEN)
    expect(fake.calls).toEqual(['next'])
    expect(events).toContain('close')
  })

  it('reports a failure that happened at the prompt on the next command', async () => {
    // arrange
    const fake = fakeAgent({ failAtOpen: new Error('disk gone') })

    // act
    const { code, out, err } = await debug(fake.agent, { lines: ['frames', 'frames'] })

    // assert
    expect(code).toBe(1)
    expect(err).toBe('error: debug session failed: disk gone\n')
    expect(out).toBe(OPEN)
    expect(fake.calls).toEqual([])
  })

  it('reports a failure nobody asked about at the end of input, once', async () => {
    // arrange
    const text = fakeAgent({ failAtOpen: new Error('disk gone') })
    const json = fakeAgent({ failAtOpen: new Error('disk gone') })

    // act
    const t = await debug(text.agent)
    const j = await debug(json.agent, { args: JSON_ARGS })

    // assert
    expect(t.code).toBe(1)
    expect(t.err).toBe('error: debug session failed: disk gone\n')
    expect(text.calls).toEqual([])
    expect(j.code).toBe(1)
    expect(j.err).toBe('')
    expect(j.out.trimEnd().split('\n').slice(1)).toEqual(['{"type":"error","command":null,"message":"debug session failed: disk gone"}'])
  })

  it('reports a failure during a command as one JSON error line', async () => {
    // arrange
    const fake = fakeAgent({ failOnNext: new Error('disk gone') })

    // act
    const { code, out, err } = await debug(fake.agent, { args: JSON_ARGS, lines: ['next', 'frames'] })

    // assert
    expect(code).toBe(1)
    expect(err).toBe('')
    expect(out.trimEnd().split('\n').slice(1)).toEqual(['{"type":"error","command":"next","message":"debug session failed: disk gone"}'])
  })

  it('keeps going after a command that fails without failing the run', async () => {
    // arrange
    const fake = fakeAgent({ answerError: new Error('resume failed') })

    // act
    const { code, out, err } = await debug(fake.agent, { lines: ['answer 1', 'frames'] })

    // assert
    expect(code).toBe(1)
    expect(err).toBe('error: resume failed\n')
    expect(out).toBe(`${OPEN}* top level  held  next: plan\n`)
    expect(fake.calls).toEqual(['answer', 'stop'])
  })
})
