import { describe, it, expect } from 'vitest'
import * as sessions from './playback-sessions.js'
import { load, playback, row, summary } from './playback-test-support.js'

describe('playback: the step list', () => {
  it('lists a fork session by run, with branches, answers and retries', async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)
    const [r0, r1] = pb.runs.map((r) => r.runId)

    // act
    const { code, out } = await playback(session, { lines: ['steps'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(2, 7),
      `run 0  ${r0}  record  version abc123  end: $interrupt`,
      row(pb, '> ', 0, 'prep', 'ok'),
      row(pb, '  ', 1, '  a/load', 'ok'),
      row(pb, '  ', 2, '  b/fetch', 'interrupt', 'answered'),
      row(pb, '  ', 3, 'fan', 'interrupt', 'branches: a done, b paused'),
      `run 1  ${r1}  record  version abc123  resumed from ${r0}  end: done`,
      row(pb, '  ', 4, '  b/fetch', 'ok', 'retry of #2'),
      row(pb, '  ', 5, 'fan', 'ok', 'branches: a done, b done; retry of #3'),
      row(pb, '  ', 6, 'merge', 'ok'),
      '',
    ].join('\n'))
  })

  it('shows a failed step with its error and the run ending in error', async () => {
    // arrange
    const session = await sessions.failing()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { lines: ['steps'] })

    // assert
    expect(out).toBe([
      summary(1, 2),
      `run 0  ${pb.runs[0]!.runId}  record  version abc123  end: $error`,
      row(pb, '> ', 0, 'plan', 'ok'),
      row(pb, '  ', 1, 'merge', 'error', 'TypeError: x is undefined'),
      '',
    ].join('\n'))
  })

  it('flags a step after lost records with ! and a patched step with ~', async () => {
    // act
    const afterGap = await playback(await sessions.gapped(1), { lines: ['steps'] })
    const patched = await playback(await sessions.patched(), { lines: ['steps'] })

    // assert
    expect(afterGap.out.split('\n')).toContainEqual(expect.stringMatching(/^ ! {3}1 {2}search /))
    expect(patched.out.split('\n')).toContainEqual(expect.stringMatching(/^ ~ {3}1 {2}search /))
  })

  it('lists one run with "steps run <n>" and rejects an unknown run', async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)
    const [r0, r1] = pb.runs.map((r) => r.runId)

    // act
    const { code, out, err } = await playback(session, { lines: ['steps run 1', 'steps run 9'] })

    // assert
    expect(out).toBe([
      summary(2, 7),
      `run 1  ${r1}  record  version abc123  resumed from ${r0}  end: done`,
      row(pb, '  ', 4, '  b/fetch', 'ok', 'retry of #2'),
      row(pb, '  ', 5, 'fan', 'ok', 'branches: a done, b done; retry of #3'),
      row(pb, '  ', 6, 'merge', 'ok'),
      '',
    ].join('\n'))
    expect(err).toBe('error: no run 9: the session has 2 runs\n')
    expect(code).toBe(1)
  })

  it('counts warnings on the run header', async () => {
    // arrange
    const session = await sessions.linear()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { extra: `version: 'def456'`, lines: ['runs'] })

    // assert
    expect(out.split('\n')).toContain(`run 0  ${pb.runs[0]!.runId}  record  version abc123  end: done  warnings: 1`)
  })

  it('shows the level of a run recorded at level trace', async () => {
    // arrange
    const session = await sessions.traced()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { lines: ['runs'] })

    // assert
    expect(out).toBe([summary(1, 3), `run 0  ${pb.runs[0]!.runId}  trace  version abc123  end: done`, ''].join('\n'))
  })
})
