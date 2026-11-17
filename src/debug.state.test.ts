import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, jsonLines, norm } from './debug-test-support.js'

const INPUT = ['--session', 's-1', '--input', '{"q":"hi"}']
/** The output after the opening banner (3 lines). */
const afterOpen = (out: string): string => norm(out).split('\n').slice(3).join('\n')
/** The output after the opening banner and the banner of one `next` on linear (5 lines). */
const afterNext = (out: string): string => norm(out).split('\n').slice(8).join('\n')

describe('debug: looking at state, updates and steps', () => {
  it('has no before or diff until a step has run', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { args: INPUT, lines: ['state before', 'state diff'] })

    // assert
    expect(afterOpen(out)).toBe('')
    expect(err).toBe('error: no step has run yet in this frame\n'.repeat(2))
  })

  it('shows the state before and after the last step, their diff, and one value in full', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, {
      args: INPUT,
      lines: ['next', 'state before', 'state after', 'state diff', 'state after notes', 'state after nope', 'state diff notes'],
    })

    // assert
    expect(afterNext(out)).toBe([
      'scope: top level',
      'q         "hi"',
      'scope: top level',
      'q         "hi"',
      'notes     ["a"]',
      'n         1',
      'scope: top level',
      '+ notes   ["a"]',
      '+ n       1',
      '[',
      '  "a"',
      ']',
      '',
    ].join('\n'))
    expect(err).toBe('error: no key "nope" in state after\nerror: a key needs before or after\n')
  })

  it('prints the last update in full, or one key of it', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { lines: ['update', 'next', 'update', 'update n', 'update zz'] })

    // assert
    expect(err).toBe('error: no step has run yet in this frame\nerror: no key "zz" in the update\n')
    expect(afterNext(out)).toBe(['{', '  "notes": [', '    "a"', '  ],', '  "n": 1', '}', '1', ''].join('\n'))
  })

  it('shows the banner alone at the start, and the error with its stack after a failure', async () => {
    // act
    const start = await debug(agents.failing().agent, { lines: ['show'] })
    const failed = await debug(agents.failing().agent, { lines: ['c', 'show --stack'] })

    // assert
    expect(afterOpen(start.out)).toBe(['stopped: start  ·  top level  ·  run <id>', 'next  plan', ''].join('\n'))
    const lines = afterOpen(failed.out).split('\n')
    expect(lines.slice(3, 8)).toEqual([
      'ended: $error  ·  run <id>',
      'last  merge        error      Nms  next: {"kind":"pause"}',
      'error  TypeError: x is undefined',
      'update  (none)',
      'TypeError: x is undefined',
    ])
    expect(lines[8]).toMatch(/^ {4}at /)
  })

  it('says when an error has no stack', async () => {
    // act
    const { out } = await debug(agents.stackless().agent, { lines: ['c', 'show --stack'] })

    // assert
    expect(norm(out).endsWith('error  Error: no trace\nupdate  (none)\n(no stack recorded)\n')).toBe(true)
  })

  it('says (none) for a step without an update, and leaves the key out in JSON', async () => {
    // act
    const text = await debug(agents.fanned().agent, { lines: ['next', 'next', 'show', 'update'] })
    const json = await debug(agents.fanned().agent, { args: ['--session', 's-1', '--json'], lines: ['next', 'next', 'update'] })

    // assert
    expect(norm(text.out)).toContain('update  (none)\nfork  a  done  touched: a\nfork  b  done  touched: b\n')
    expect(norm(text.out).endsWith('fork  b  done  touched: b\n(none)\n')).toBe(true)
    const update = jsonLines(json.out)[3]!
    expect(update['type']).toBe('update')
    expect('update' in update).toBe(false)
  })

  it('sets a key, keeps the rest of the state, and diffs the next step from the patched state', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { lines: ['next', 'set n 9', 'set fresh "x"', 'state', 'next'] })

    // assert
    expect(err).toBe('')
    expect(afterNext(out)).toBe([
      '~ n       1 → 9',
      '+ fresh   "x"',
      'scope: top level',
      'notes     ["a"]',
      'n         9',
      'fresh     "x"',
      'stopped: step  ·  top level  ·  run <id>',
      'last  search       ok         Nms  next: {"kind":"step","name":"summarize"}',
      '  ~ notes   ["a"] → ["a","b"]',
      '  + done    true',
      'next  summarize',
      '',
    ].join('\n'))
  })

  it('hands the patch to the run', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { lines: ['next', 'set n 9', 'c', 'state after n'] })

    // assert
    expect(out.endsWith('\n9\n')).toBe(true)
  })

  it('refuses a value that is not JSON, a framework key, and a patch after the end', async () => {
    // act
    const { err } = await debug(agents.linear().agent, { lines: ['next', 'set n nope', 'set $error 1', 'c', 'set n 1'] })

    // assert
    const lines = err.trimEnd().split('\n')
    expect(lines[0]).toMatch(/^error: not JSON: /)
    expect(lines[1]).toBe('error: setState(): framework key "$error" cannot be set')
    expect(lines[2]).toBe('error: setState(): the debug session has ended')
  })
})
