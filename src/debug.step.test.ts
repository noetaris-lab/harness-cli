import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, norm } from './debug-test-support.js'

const OPEN = ['session s-1  agent linear', 'stopped: start  ·  top level  ·  run <id>', 'next  plan']
const AFTER_PLAN = [
  'stopped: step  ·  top level  ·  run <id>',
  'last  plan         ok         Nms  next: {"kind":"step","name":"search"}',
  '  + notes   ["a"]',
  '  + n       1',
  'next  search',
]
const AT_SEARCH = 'stopped: breakpoint  ·  top level  ·  run <id>'

describe('debug: stepping and the stop banner', () => {
  it('prints a banner after each step: last step, its diff, the next step, then the end', async () => {
    // act
    const { code, out, err } = await debug(agents.linear().agent, { lines: ['next', 'next', 'next'] })

    // assert
    expect(err).toBe('')
    expect(code).toBe(0)
    expect(norm(out)).toBe([
      ...OPEN,
      ...AFTER_PLAN,
      'stopped: step  ·  top level  ·  run <id>',
      'last  search       ok         Nms  next: {"kind":"step","name":"summarize"}',
      '  ~ notes   ["a"] → ["a","b"]',
      '  + done    true',
      'next  summarize',
      'ended: done  ·  run <id>',
      'last  summarize    ok         Nms  next: {"kind":"end"}  signal: done',
      `  + text    "${'x'.repeat(119)}… (+182 chars)`,
      '',
    ].join('\n'))
  })

  it('accepts n and c for next and continue', async () => {
    // act
    const long = await debug(agents.linear().agent, { lines: ['next', 'continue'] })
    const short = await debug(agents.linear().agent, { lines: ['n', 'c'] })

    // assert
    expect(norm(short.out)).toBe(norm(long.out))
    expect(norm(short.out)).toContain('ended: done')
  })

  it('reports the API refusal after the end, and exits 1 on a pipe', async () => {
    // act
    const { code, out, err } = await debug(agents.linear().agent, { lines: ['c', 'next'] })

    // assert
    expect(norm(out)).toContain('ended: done  ·  run <id>')
    expect(err).toBe('error: next(): the debug session has ended\n')
    expect(code).toBe(1)
  })

  it('sets, lists and clears a breakpoint', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { lines: ['break search', 'breaks', 'c', 'clear search', 'c', 'clear nope'] })

    // assert
    expect(norm(out)).toBe([
      ...OPEN,
      '  search',
      '  search',
      AT_SEARCH,
      'last  plan         ok         Nms  next: {"kind":"step","name":"search"}',
      '  + notes   ["a"]',
      '  + n       1',
      'next  search',
      '(none)',
      'ended: done  ·  run <id>',
      'last  summarize    ok         Nms  next: {"kind":"end"}  signal: done',
      `  + text    "${'x'.repeat(119)}… (+182 chars)`,
      '',
    ].join('\n'))
    expect(err).toBe('error: no breakpoint on "nope"\n')
  })

  it('stops at a conditional breakpoint only when the expression on state is true', async () => {
    // act
    const no = await debug(agents.linear().agent, { lines: ['break search when state.n > 5', 'c'] })
    const yes = await debug(agents.linear().agent, { lines: ['break search when state.n === 1', 'breaks', 'c'] })

    // assert
    expect(norm(no.out)).not.toContain('stopped: breakpoint')
    expect(norm(no.out)).toContain('ended: done')
    expect(yes.out).toContain('  search  when state.n === 1\n')
    expect(norm(yes.out)).toContain(`${AT_SEARCH}\n`)
    expect(norm(yes.out)).not.toContain('ended:')
  })

  it('sets nothing when the condition is not valid JavaScript', async () => {
    // act
    const { out, err } = await debug(agents.linear().agent, { lines: ['break search when )(', 'breaks'] })

    // assert
    expect(err).toMatch(/^error: bad condition: /)
    expect(norm(out)).toBe([...OPEN, '(none)', ''].join('\n'))
  })

  it('shows what a condition threw', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { lines: ['break search when state.missing.x', 'c'] })

    // assert
    const lines = norm(out).split('\n')
    expect(lines[3]).toBe('  search  when state.missing.x')
    expect(lines[4]).toBe(AT_SEARCH)
    expect(lines[5]).toMatch(/^condition threw: TypeError: /)
  })

  it('replaces a breakpoint set again on the same step', async () => {
    // act
    const { out } = await debug(agents.linear().agent, { lines: ['break search when false', 'break search', 'breaks', 'c'] })

    // assert
    expect(norm(out)).toContain(['  search  when false', '  search', '  search', AT_SEARCH].join('\n'))
  })

  it('caps the banner diff at 10 lines, and prints all of it with state diff', async () => {
    // act
    const { out } = await debug(agents.wide().agent, { lines: ['next', 'state diff'] })

    // assert
    const keys = Array.from({ length: 12 }, (_, i) => `k${String(i + 1).padStart(2, '0')}`)
    expect(norm(out)).toBe([
      'session s-1  agent wide',
      'stopped: start  ·  top level  ·  run <id>',
      'next  plan',
      'ended: done  ·  run <id>',
      'last  plan         ok         Nms  next: {"kind":"end"}  signal: done',
      ...keys.slice(0, 10).map((k, i) => `  + ${k}     ${i + 1}`),
      '  … 2 more, type "state diff"',
      'scope: top level',
      ...keys.map((k, i) => `+ ${k}     ${i + 1}`),
      '',
    ].join('\n'))
  })

  it('prints no diff lines for a step that changed nothing', async () => {
    // act
    const { out } = await debug(agents.quiet().agent, { lines: ['next'] })

    // assert
    expect(norm(out)).toBe([
      'session s-1  agent quiet',
      'stopped: start  ·  top level  ·  run <id>',
      'next  plan',
      'ended: done  ·  run <id>',
      'last  plan         ok         Nms  next: {"kind":"end"}  signal: done',
      '',
    ].join('\n'))
  })

  it('marks a key whose value could not be copied as shared', async () => {
    // act
    const { out } = await debug(agents.odd().agent, { lines: ['next'] })

    // assert
    expect(out).toMatch(/^ {2}\+ fn {6}.* \(shared\)$/m)
    expect(out).not.toMatch(/^ {2}\+ big .*\(shared\)$/m)
  })

  it('shows the error a run ended with, and still exits 0', async () => {
    // act
    const { code, out, err } = await debug(agents.failing().agent, { lines: ['c'] })

    // assert
    expect(err).toBe('')
    expect(code).toBe(0)
    expect(norm(out)).toBe([
      'session s-1  agent failing',
      'stopped: start  ·  top level  ·  run <id>',
      'next  plan',
      'ended: $error  ·  run <id>',
      'last  merge        error      Nms  next: {"kind":"pause"}',
      'error  TypeError: x is undefined',
      '',
    ].join('\n'))
  })

  it('takes no argument to continue but all', async () => {
    // act
    const bad = await debug(agents.linear().agent, { lines: ['continue foo'] })
    const all = await debug(agents.linear().agent, { lines: ['continue all'] })
    const plain = await debug(agents.linear().agent, { lines: ['c'] })

    // assert
    expect(bad.err).toBe('error: continue takes no argument but "all"\n')
    expect(norm(all.out)).toBe(norm(plain.out))
  })
})
