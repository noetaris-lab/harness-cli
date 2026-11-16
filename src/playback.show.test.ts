import { describe, it, expect } from 'vitest'
import * as sessions from './playback-sessions.js'
import { load, playback, summary } from './playback-test-support.js'

describe('playback: show', () => {
  it('shows an interrupted branch step with its prompt and answer', async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)

    // act
    const { code, out } = await playback(session, { lines: ['show 2'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([
      summary(2, 7),
      '#2  b/fetch  (run 0, branch b)',
      `outcome    interrupt   ${pb.steps[2]!.durationMs}ms   next: {"kind":"pause"}`,
      'interrupt  i-12  prompt: {"question":"approve?"}  answered: {"ok":true}',
      'update     (none)',
      '',
    ].join('\n'))
  })

  it('shows the branches of a fork step', async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { lines: ['show 3'] })

    // assert
    expect(out).toBe([
      summary(2, 7),
      '#3  fan  (run 0)',
      `outcome    interrupt   ${pb.steps[3]!.durationMs}ms   next: {"kind":"pause"}`,
      'update     (none)',
      'fork       a  done    touched: a',
      '           b  paused  touched: -',
      '',
    ].join('\n'))
  })

  it('shows the error of a failed step, and its stack only on request', async () => {
    // arrange
    const session = await sessions.failing()
    const pb = await load(session)
    const step = pb.steps[1]!

    // act
    const plain = await playback(session, { lines: ['show 1'] })
    const withStack = await playback(session, { lines: ['show 1 --stack'] })

    // assert
    const block = [
      '#1  merge  (run 0)',
      `outcome    error   ${step.durationMs}ms   next: {"kind":"pause"}`,
      'update     (none)',
      'error      TypeError: x is undefined',
    ]
    expect(plain.out).toBe([summary(1, 2), ...block, ''].join('\n'))
    expect(withStack.out).toBe([summary(1, 2), ...block, step.error!.stack!, ''].join('\n'))
  })

  it('keeps the path of a step recorded at level trace and says its update was not recorded', async () => {
    // arrange
    const session = await sessions.traced()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { lines: ['show 1'] })

    // assert
    expect(out).toBe([
      summary(1, 3),
      '#1  search  (run 0)',
      `outcome    ok   ${pb.steps[1]!.durationMs}ms   next: {"kind":"step","name":"summarize"}`,
      'update     (not recorded: level trace)',
      '',
    ].join('\n'))
  })

  it('names the keys a debug patch set before the step', async () => {
    // act
    const { out } = await playback(await sessions.patched(), { lines: ['show 1'] })

    // assert
    expect(out.split('\n')).toContain('patches    before this step: n')
  })
})
