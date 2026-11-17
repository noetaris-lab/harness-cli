import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, jsonLines } from './debug-test-support.js'

const JSON_ARGS = ['--session', 's-1', '--json']

describe('debug --json', () => {
  it('prints one session line with the start stop when it opens', async () => {
    // act
    const { code, out } = await debug(agents.linear().agent, { args: JSON_ARGS })

    // assert
    expect(code).toBe(0)
    const lines = jsonLines(out)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ type: 'session', sessionId: 's-1', agentId: 'linear', stop: { kind: 'step', reason: 'start', next: 'plan', frame: [] } })
  })

  it('prints exactly one line per command, of the agreed type', async () => {
    // act
    const { out } = await debug(agents.linear().agent, {
      args: JSON_ARGS,
      lines: ['next', 'frames', 'break search', 'breaks', 'state', 'state diff', 'state after n', 'update', 'set n 9', 'help', 'bogus', 'answer 1'],
    })

    // assert
    const lines = jsonLines(out).slice(1)
    expect(lines.map((l) => l['type'])).toEqual(['stop', 'frames', 'breakpoints', 'breakpoints', 'state', 'diff', 'value', 'update', 'set', 'help', 'error', 'error'])
    const [stop, frames, set1, , state, diff, value, update, set, help, bogus, answer] = lines as Record<string, any>[] // any: reading nested JSON
    expect(stop!['stop'].last.name).toBe('plan')
    expect(frames).toMatchObject({ focus: [], frames: [{ frame: [], status: 'held', next: 'search' }] })
    expect(set1!['breakpoints']).toEqual([{ step: 'search' }])
    expect(state).toMatchObject({ which: 'after', scope: [], shared: [] })
    expect(state!['values'].n).toBe(1)
    expect(diff).toMatchObject({ scope: [], changes: [{ key: 'notes', op: 'add', after: ['a'] }, { key: 'n', op: 'add', after: 1 }] })
    expect(value).toEqual({ type: 'value', which: 'after', key: 'n', value: 1 })
    expect(update!['update'].values).toEqual({ notes: ['a'], n: 1 })
    expect(set!['patch']).toEqual({ n: 9 })
    expect(set!['state'].values.n).toBe(9)
    expect(help!['commands']).toContainEqual(expect.objectContaining({ name: 'next', aliases: ['n'] }))
    expect(bogus).toEqual({ type: 'error', command: 'bogus', message: 'unknown command "bogus"' })
    expect(answer).toMatchObject({ type: 'error', command: 'answer', reason: 'not-held' })
  })

  it('prints one key of the update as a value line, never as an update line', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { args: JSON_ARGS, lines: ['next', 'update n'] })

    // assert
    expect(jsonLines(out)[2]).toEqual({ type: 'value', which: 'update', key: 'n', value: 1 })
  })

  it('keeps the name, message and stack of an error', async () => {
    // act
    const { out } = await debug(agents.failing().agent, { args: JSON_ARGS, lines: ['c'] })

    // assert
    const error = jsonLines(out)[1]!['stop'].last.error
    expect(error).toEqual({ name: 'TypeError', message: 'x is undefined', stack: expect.stringMatching(/^TypeError: x is undefined\n {4}at /) })
  })

  it('prints values JSON cannot hold instead of failing the line', async () => {
    // act
    const { code, out } = await debug(agents.odd().agent, { args: JSON_ARGS, lines: ['next'] })

    // assert
    expect(code).toBe(0)
    const lines = jsonLines(out)
    expect(lines.map((l) => l['type'])).toEqual(['session', 'stop'])
    const values = lines[1]!['stop'].state.values
    expect(values.big).toBe('12')
    expect(values.loop).toEqual({ name: 'loop', self: '[Circular]' })
    expect('fn' in values).toBe(false)
    expect(lines[1]!['stop'].state.shared).toContain('fn')
  })

  it('lists pending interrupts and breakpoint conditions', async () => {
    // act
    const { out } = await debug(agents.twoAsks().agent, { args: JSON_ARGS, lines: ['c', 'interrupts', 'break merge when state.n === 1'] })

    // assert
    const [, , interrupts, breakpoints] = jsonLines(out)
    expect(interrupts).toEqual({
      type: 'interrupts',
      pending: [
        { interruptId: 'i-12', prompt: { question: 'approve?' }, frame: ['b'] },
        { interruptId: 'i-13', prompt: 'pick one', frame: ['c'] },
      ],
    })
    expect(breakpoints).toEqual({ type: 'breakpoints', breakpoints: [{ step: 'merge', when: 'state.n === 1' }] })
  })

  it('keeps a condition error that is not an Error', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { args: JSON_ARGS, lines: ["break search when (() => { throw 'str' })()", 'c'] })

    // assert
    expect(jsonLines(out)[2]!['stop'].conditionError).toBe('str')
  })
})
