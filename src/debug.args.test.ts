import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, norm } from './debug-test-support.js'

describe('debug: bad command lines', () => {
  it.each([
    ['break', 'break needs a step name'],
    ['break search x', 'expected "when <expr>" after the step'],
    ['break search when', 'when needs an expression'],
    ['clear', 'usage: clear <step>'],
    ['clear a b', 'usage: clear <step>'],
    ['focus', 'focus needs a frame path'],
    ['show x', 'usage: show [--stack]'],
    ['state a b c', 'usage: state [before|after|diff] [key]'],
    ['state diff n', 'a key needs before or after'],
    ['state before', 'no step has run yet in this frame'],
    ['state nope', 'no key "nope" in state after'],
    ['update', 'no step has run yet in this frame'],
    ['update a b', 'usage: update [key]'],
    ['set n', 'set needs a key and a JSON value'],
    ['set n {x', 'not JSON: '],
    ['next x', 'next takes no arguments'],
    ['into x', 'into takes no arguments'],
    ['ca x', 'ca takes no arguments'],
    ['stop x', 'stop takes no arguments'],
    ['breaks x', 'breaks takes no arguments'],
    ['frames x', 'frames takes no arguments'],
    ['interrupts', 'not at an interrupt'],
    ['answer', 'answer needs a JSON value'],
  ])('rejects "%s" and changes nothing', async (line, message) => {
    // act
    const { code, out, err } = await debug(agents.linear().agent, { lines: [line, 'breaks'] })

    // assert
    expect(err.startsWith(`error: ${message}`)).toBe(true)
    expect(err.split('\n')).toHaveLength(2)
    expect(code).toBe(1)
    expect(norm(out)).toBe('session s-1  agent linear\nstopped: start  ·  top level  ·  run <id>\nnext  plan\n(none)\n')
  })

  it('asks for a JSON value after an interrupt id', async () => {
    // act
    const { err } = await debug(agents.twoAsks().agent, { lines: ['c', 'answer i-12'] })

    // assert
    expect(err).toBe('error: answer needs a JSON value\n')
  })

  it('prints a condition that threw a non-Error as the value itself', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { lines: ["break search when (() => { throw 'str' })()", 'c'] })

    // assert
    expect(out).toContain('\ncondition threw: str\n')
  })
})
