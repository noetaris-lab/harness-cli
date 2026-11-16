import { describe, it, expect } from 'vitest'
import * as sessions from './playback-sessions.js'
import { jsonLines, playback, summary } from './playback-test-support.js'

const TOP = 'scope: top level'

describe('playback: state', () => {
  it('shows the state after a step by default, merged with the config schema reducers', async () => {
    // act
    const { code, out } = await playback(await sessions.linear(), { lines: ['state 1'] })

    // assert
    expect(code).toBe(0)
    expect(out).toBe([summary(1, 3), TOP, 'notes     ["a","b"]', 'n         1', 'done      true', ''].join('\n'))
  })

  it('shows the state before a step, and an empty state as (empty)', async () => {
    // act
    const { out } = await playback(await sessions.linear(), { lines: ['state before 1', 'state before 0'] })

    // assert
    expect(out).toBe([summary(1, 3), TOP, 'notes     ["a"]', 'n         1', TOP, '(empty)', ''].join('\n'))
  })

  it('shows what a step changed with state diff', async () => {
    // act
    const linear = await playback(await sessions.linear(), { lines: ['state diff 1'] })
    const failing = await playback(await sessions.failing(), { lines: ['state diff 1'] })

    // assert
    expect(linear.out).toBe([summary(1, 3), TOP, '~ notes   ["a"] → ["a","b"]', '+ done    true', ''].join('\n'))
    expect(failing.out).toBe([summary(1, 2), TOP, '(no change)', ''].join('\n'))
  })

  it("shows a branch step's state in the branch's scope", async () => {
    // act
    const { out } = await playback(await sessions.forked(), { lines: ['state 1'] })

    // assert
    expect(out).toBe([summary(2, 7), 'scope: a', 'notes     ["prep"]', 'a         1', ''].join('\n'))
  })

  it.each([
    ['a run recorded at level trace', 'traced', 1, 'the run was recorded at level "trace" (path only, no updates)'],
    ['a run with no session-store row', 'traceOnly', 0, 'the session store has no row for this run, so its starting state is unknown'],
    ['a step after lost records', 'gapped', 1, 'records were lost before this step'],
  ] as const)('says in plain words why the state is unknown for %s', async (_label, builder, index, sentence) => {
    // arrange
    const session = builder === 'gapped' ? await sessions.gapped(1) : await sessions[builder]()

    // act
    const { out } = await playback(session, { lines: [`state ${index}`] })

    // assert: the last lines (the gap session opens with a warnings block)
    expect(out.split('\n').slice(-3)).toEqual([TOP, `state unknown: ${sentence}`, ''])
  })

  it('reports the unknown side of a diff, in text and in JSON', async () => {
    // act
    const text = await playback(await sessions.traced(), { lines: ['state diff 1'] })
    const json = await playback(await sessions.traceOnly(), { args: ['--session', 's-42', '--json'], lines: ['state diff 0'] })

    // assert
    expect(text.out.split('\n').slice(1)).toEqual([TOP, 'state unknown: the run was recorded at level "trace" (path only, no updates)', ''])
    expect(jsonLines(json.out)[1]).toEqual({ type: 'diff', index: 0, scope: [], known: false, reason: 'no-initial-state' })
  })

  it('cuts a long value in the overview and shows it in full by key', async () => {
    // arrange
    const json = JSON.stringify(sessions.LONG_TEXT)

    // act
    const { out } = await playback(await sessions.linear(), { lines: ['state 2', 'state after 2 text'] })

    // assert
    const lines = out.split('\n')
    expect(lines).toContain(`text      ${json.slice(0, 120)}… (+${json.length - 120} chars)`)
    expect(lines.at(-2)).toBe(json)
  })

  it('rejects an unknown key, and a key on a diff', async () => {
    // act
    const { code, err } = await playback(await sessions.linear(), { lines: ['state after 1 nope', 'state diff 1 notes'] })

    // assert
    expect(err).toBe('error: no key "nope" in state after #1\nerror: a key needs before or after\n')
    expect(code).toBe(1)
  })

  it("prints a step's update in full, or why it was not recorded", async () => {
    // act
    const linear = await playback(await sessions.linear(), { lines: ['update 1'] })
    const traced = await playback(await sessions.traced(), { lines: ['update 1'] })

    // assert
    expect(linear.out).toBe([summary(1, 3), '{', '  "notes": [', '    "b"', '  ],', '  "done": true', '}', ''].join('\n'))
    expect(traced.out).toBe([summary(1, 3), '(not recorded: level trace)', ''].join('\n'))
  })
})
