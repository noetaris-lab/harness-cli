import { describe, it, expect } from 'vitest'
import type { PlaybackRun, PlaybackStep } from '@noetaris/harness-recorder'
import { compactValue, diffText, runHeader, showBlock, stepLine } from './text.js'

function step(over: Partial<PlaybackStep> = {}): PlaybackStep {
  return {
    index: 0, runIndex: 0, seq: 0, at: 0, step: 'work', outcome: 'ok', durationMs: 1, next: { kind: 'end' },
    patchesBefore: [], afterGap: false, ...over,
  }
}

function run(over: Partial<PlaybackRun> = {}): PlaybackRun {
  return { index: 0, runId: 'r', level: 'record', steps: { from: 0, to: 1 }, trailingPatches: [], answers: [], ...over }
}

const patch = { kind: 'patch', agentId: 'a', sessionId: 's', at: 0, runId: 'r', seq: 0, before: 'work', keys: ['n'], patch: { n: 1 } } as const

describe('compactValue', () => {
  it('keeps a value of exactly 120 characters and cuts one of 121', () => {
    // arrange
    const at120 = 'y'.repeat(118)
    const at121 = 'y'.repeat(119)

    // act + assert
    expect(compactValue(at120)).toBe(JSON.stringify(at120))
    expect(compactValue(at121)).toBe(`${JSON.stringify(at121).slice(0, 120)}… (+1 chars)`)
  })

  it('falls back to String() for values JSON cannot hold', () => {
    expect(compactValue(10n)).toBe('10')
    expect(compactValue(undefined)).toBe('undefined')
  })
})

describe('diffText', () => {
  it('marks removed and added keys, in before order then new keys', () => {
    // act
    const text = diffText(
      { known: true, values: { tmp: 1, notes: ['a'] } },
      { known: true, values: { notes: ['a'], x: 2 } },
    )

    // assert
    expect(text).toBe('- tmp     (removed)\n+ x       2\n')
  })

  it('counts a value JSON cannot hold as changed', () => {
    expect(diffText({ known: true, values: { v: 10n } }, { known: true, values: { v: 10n } })).toBe('~ v       10 → 10\n')
  })

  it('reports the before side first when both sides are unknown', () => {
    expect(diffText({ known: false, reason: 'gap' }, { known: false, reason: 'trace-level' }))
      .toBe('state unknown: records were lost before this step\n')
  })
})

describe('stepLine', () => {
  it('shows ! when records were lost, even when a patch was also applied', () => {
    expect(stepLine(step({ afterGap: true, patchesBefore: [patch] }), false).startsWith(' !   0  work')).toBe(true)
  })

  it('joins notes with "; " and keeps only the first line of an error message', () => {
    // arrange
    const failed = step({
      outcome: 'error',
      fork: { branches: [{ name: 'a', status: 'done', touchedKeys: [] }] },
      error: { name: 'Error', message: 'line1\nline2' },
    })

    // act + assert
    expect(stepLine(failed, false)).toBe(`     0  work                error         1ms   branches: a done; Error: line1`)
  })

  it('cuts a note longer than 120 characters', () => {
    // arrange
    const note = `Error: ${'z'.repeat(200)}`

    // act
    const line = stepLine(step({ outcome: 'error', error: { name: 'Error', message: 'z'.repeat(200) } }), false)

    // assert
    expect(line.endsWith(`   ${note.slice(0, 120)}… (+${note.length - 120} chars)`)).toBe(true)
  })
})

describe('runHeader', () => {
  it.each([
    ['a continued turn', run({ index: 2, runId: 'r2', continuedFrom: 'r1', end: { signal: 'done' } }), 'run 2  r2  record  continues r1  end: done'],
    ['a branched run', run({ branchedFrom: { sessionId: 's0', runId: 'r0' }, end: { signal: 'done' } }), 'run 0  r  record  branched from s0/r0  end: done'],
    ['a traced run with no run-end', run(), 'run 0  r  record  end: -'],
  ])('describes %s', (_label, value, expected) => {
    expect(runHeader(value, 0)).toBe(expected)
  })
})

describe('showBlock', () => {
  it.each([
    ['the signal on the outcome line', step({ signal: 'stop' }), 'outcome    ok   1ms   next: {"kind":"end"}   signal: stop'],
    ['a prompt that could not be recorded', step({ outcome: 'interrupt', interrupt: { interruptId: 'i', promptError: 'cyclic' } }), 'interrupt  i  prompt not recorded: cyclic'],
    ['an update that could not be recorded', step({ updateError: 'not JSON' }), 'update     (not recorded: not JSON)'],
    ['no update in a recorded run', step(), 'update     (none)'],
  ])('shows %s', (_label, value, line) => {
    expect(showBlock(value, run(), false).split('\n')).toContain(line)
  })

  it('says when an error has no stack', () => {
    // act
    const lines = showBlock(step({ outcome: 'error', error: { name: 'Error', message: 'bad' } }), run(), true).split('\n')

    // assert
    expect(lines.slice(-3)).toEqual(['error      Error: bad', '(no stack recorded)', ''])
  })
})
