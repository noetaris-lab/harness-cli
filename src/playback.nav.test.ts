import { describe, it, expect } from 'vitest'
import * as sessions from './playback-sessions.js'
import { load, playback, row, summary } from './playback-test-support.js'

describe('playback: moving the cursor', () => {
  it('moves with next and prev, printing the step it lands on', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { code, out } = await playback(session, { lines: ['next', 'next', 'prev', 'steps'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(1, 3),
      row(pb, '> ', 1, 'search'),
      row(pb, '> ', 2, 'summarize'),
      row(pb, '> ', 1, 'search'),
      `run 0  ${pb.runs[0]!.runId}  record  version abc123  end: done`,
      row(pb, '  ', 0, 'plan'),
      row(pb, '> ', 1, 'search'),
      row(pb, '  ', 2, 'summarize'),
      '',
    ].join('\n'))
  })

  it('stays put at the first and the last step', async () => {
    // arrange
    const session = await sessions.linear()

    // act
    const { code, out, err } = await playback(session, { lines: ['prev', 'next', 'next', 'next', 'show'] })

    // assert
    expect(err).toBe('error: already at the first step\nerror: already at the last step\n')
    expect(out.split('\n')).toContain('#2  summarize  (run 0)')
    expect(code).toBe(1)
  })

  it('finds a step by name after the cursor, and does not wrap', async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)

    // act
    const { out, err } = await playback(session, { lines: ['goto fetch', 'goto fetch', 'goto fetch'] })

    // assert
    expect(out).toBe([
      summary(2, 7),
      row(pb, '> ', 2, '  b/fetch', 'interrupt', 'answered'),
      row(pb, '> ', 4, '  b/fetch', 'ok', 'retry of #2'),
      '',
    ].join('\n'))
    expect(err).toBe('error: no step "fetch" after #4\n')
  })

  it('goes to an index, and show moves the cursor', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { code, out } = await playback(session, { lines: ['goto 2', 'show 0', 'next'] })

    // assert
    expect(code).toBe(0)
    const lines = out.split('\n')
    expect(lines[1]).toBe(row(pb, '> ', 2, 'summarize'))
    expect(lines[2]).toBe('#0  plan  (run 0)')
    expect(lines.at(-2)).toBe(row(pb, '> ', 1, 'search'))
  })

  it('reports a bad index and goes on', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { code, out, err } = await playback(session, { lines: ['show 99', 'state after 99', 'show x', 'runs'] })

    // assert
    expect(err).toBe([
      'error: no step 99: the session has 3 steps',
      'error: no step 99: the session has 3 steps',
      'error: not a step index: "x"',
      '',
    ].join('\n'))
    expect(out).toBe([summary(1, 3), `run 0  ${pb.runs[0]!.runId}  record  version abc123  end: done`, ''].join('\n'))
    expect(code).toBe(1)
  })

  it('does not move the cursor when a state command fails', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { out, err } = await playback(session, { lines: ['state after 2 nokey', 'next'] })

    // assert
    expect(err).toBe('error: no key "nokey" in state after #2\n')
    expect(out).toBe([summary(1, 3), row(pb, '> ', 1, 'search'), ''].join('\n'))
  })
})
