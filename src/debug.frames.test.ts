import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, jsonLines, norm } from './debug-test-support.js'

/** The output after the opening banner (3 lines). */
const afterOpen = (out: string): string => norm(out).split('\n').slice(3).join('\n')

const AFTER_PREP = [
  'stopped: step  ·  top level  ·  run <id>',
  'last  prep         ok         Nms  next: {"kind":"step","name":"fan"}',
  '  + n       1',
  'next  fan',
]
const ENTRY_A = ['stopped: fork-entry  ·  branch a  ·  run <id>', 'frames: a held, b held', 'next  load']
const AFTER_FAN = [
  'last  fan          ok         Nms  next: {"kind":"step","name":"merge"}',
  '  + a       1',
  '  + b       2',
  'next  merge',
]

describe('debug: fork frames', () => {
  it('lists the single top frame before any fork', async () => {
    // act
    const { out } = await debug(agents.fanned().agent, { lines: ['frames'] })

    // assert
    expect(afterOpen(out)).toBe('* top level  held  next: prep\n')
  })

  it('steps into a fork, holding every branch, and shows the frame tree', async () => {
    // act
    const { out, err } = await debug(agents.fanned().agent, { lines: ['next', 'into', 'frames'] })

    // assert
    expect(err).toBe('')
    expect(afterOpen(out)).toBe([
      ...AFTER_PREP,
      ...ENTRY_A,
      '  top level  in-fork',
      '*   a  held  next: load',
      '    b  held  next: fetch',
      '',
    ].join('\n'))
  })

  it('refuses into where the next step is not a fork, and takes i at a fork', async () => {
    // act
    const bad = await debug(agents.fanned().agent, { lines: ['into'] })
    const long = await debug(agents.fanned().agent, { lines: ['next', 'into'] })
    const short = await debug(agents.fanned().agent, { lines: ['next', 'i'] })

    // assert
    expect(bad.err).toBe('error: stepInto(): the next step is not a fork\n')
    expect(norm(short.out)).toBe(norm(long.out))
    expect(norm(short.out)).toContain(ENTRY_A.join('\n'))
  })

  it('steps a focused branch to its end, moving focus to the branch still held, then joins', async () => {
    // act
    const { out, err } = await debug(agents.fanned().agent, { lines: ['next', 'into', 'focus b', 'frames', 'next', 'next'] })

    // assert
    expect(err).toBe('')
    expect(afterOpen(out)).toBe([
      ...AFTER_PREP,
      ...ENTRY_A,
      'stopped: fork-entry  ·  branch b  ·  run <id>',
      'frames: a held, b held',
      'next  fetch',
      '  top level  in-fork',
      '    a  held  next: load',
      '*   b  held  next: fetch',
      'stopped: branch-end  ·  branch a  ·  run <id>',
      'frame b ended: done',
      'next  load',
      'stopped: step  ·  top level  ·  run <id>',
      ...AFTER_FAN,
      '',
    ].join('\n'))
  })

  it('refuses to focus a frame that is not held', async () => {
    // act
    const { out, err } = await debug(agents.fanned().agent, { lines: ['next', 'into', 'focus top', 'focus zz', 'frames'] })

    // assert
    expect(err).toBe('error: focus(): the debug session is not stopped where this command applies\n'.repeat(2))
    expect(afterOpen(out).endsWith('  top level  in-fork\n*   a  held  next: load\n    b  held  next: fetch\n')).toBe(true)
  })

  it('releases every branch with continue all, and the run goes on after the join', async () => {
    // act
    const ends = await debug(agents.fanned().agent, { lines: ['next', 'into', 'continue all'] })
    const short = await debug(agents.fanned().agent, { lines: ['next', 'into', 'ca'] })
    const breaks = await debug(agents.fanned().agent, { lines: ['break merge', 'next', 'into', 'ca'] })

    // assert
    expect(norm(ends.out)).toContain(['ended: done  ·  run <id>', 'last  merge        ok         Nms  next: {"kind":"end"}  signal: done', '  + m       true', ''].join('\n'))
    expect(norm(short.out)).toBe(norm(ends.out))
    expect(norm(breaks.out).endsWith(['stopped: breakpoint  ·  top level  ·  run <id>', ...AFTER_FAN, ''].join('\n'))).toBe(true)
  })

  it('steps over a whole fork with next, and shows its branches', async () => {
    // act
    const { out } = await debug(agents.fanned().agent, { lines: ['next', 'next', 'show'] })

    // assert
    const banner = ['stopped: step  ·  top level  ·  run <id>', ...AFTER_FAN]
    expect(afterOpen(out)).toBe([
      ...AFTER_PREP,
      ...banner,
      ...banner,
      'update  (none)',
      'fork  a  done  touched: a',
      'fork  b  done  touched: b',
      '',
    ].join('\n'))
  })

  it('names nested frames by their path, indents them by depth, and focuses them by path', async () => {
    // act
    const text = await debug(agents.nested().agent, { lines: ['next', 'into', 'focus b', 'into', 'frames', 'focus b/y'] })
    const json = await debug(agents.nested().agent, { args: ['--session', 's-1', '--json'], lines: ['next', 'into', 'focus b', 'into', 'frames'] })

    // assert
    expect(text.err).toBe('')
    expect(norm(text.out).endsWith([
      'stopped: fork-entry  ·  branch b/x  ·  run <id>',
      'frames: b/x held, b/y held',
      'next  one',
      '  top level  in-fork',
      '    a  held  next: load',
      '    b  in-fork',
      '*     b/x  held  next: one',
      '      b/y  held  next: two',
      'stopped: fork-entry  ·  branch b/y  ·  run <id>',
      'frames: b/x held, b/y held',
      'next  two',
      '',
    ].join('\n'))).toBe(true)
    const frames = jsonLines(json.out)[5]!
    expect(frames['type']).toBe('frames')
    expect(frames['focus']).toEqual(['b', 'x'])
  })
})
