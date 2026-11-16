import { describe, it, expect } from 'vitest'
import type { PlaybackRun, PlaybackStep } from '@noetaris/harness-recorder'
import { updateJson } from './commands/playback/commands.js'
import * as sessions from './playback-sessions.js'
import { jsonLines, load, playback } from './playback-test-support.js'

const JSON_ARGS = ['--session', 's-42', '--json']
/** What JSON keeps of a value: the CLI prints JSON, so compare with the JSON form. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

describe('playback --json', () => {
  it('prints exactly one JSON line per command, errors included', async () => {
    // arrange
    const lines = ['runs', 'steps', 'show 4', 'next', 'state 1', 'state diff 1', 'state after 1 notes', 'update 1', 'warnings', 'help', 'bogus']

    // act
    const { out } = await playback(await sessions.forked(), { args: JSON_ARGS, lines })

    // assert
    expect(jsonLines(out).map((line) => line['type'])).toEqual([
      'session', 'runs', 'steps', 'step', 'step', 'state', 'diff', 'value', 'update', 'warnings', 'help', 'error',
    ])
  })

  it("gives the playback API's own objects, uncut", async () => {
    // arrange
    const session = await sessions.forked()
    const pb = await load(session)

    // act
    const { out } = await playback(session, { args: JSON_ARGS, lines: ['runs', 'show 4', 'next', 'state 1'] })

    // assert
    const [, runs, show, next, state] = jsonLines(out)
    expect(runs).toEqual({ type: 'runs', runs: asJson(pb.runs) })
    expect(show).toEqual({ type: 'step', cursor: 4, step: asJson(pb.steps[4]) })
    expect(next).toEqual({ type: 'step', cursor: 5, step: asJson(pb.steps[5]) })
    expect(state).toEqual({ type: 'state', index: 1, which: 'after', scope: ['a'], view: asJson(pb.stateAt(1).after) })
  })

  it('does not cut long values', async () => {
    // act
    const { out } = await playback(await sessions.linear(), { args: JSON_ARGS, lines: ['state 2'] })

    // assert
    const state = jsonLines(out)[1] as { view: { values: Record<string, unknown> } }
    expect(state.view.values['text']).toBe(sessions.LONG_TEXT)
  })

  it('copies the level and leaves out an update that was not recorded', async () => {
    // act
    const { out } = await playback(await sessions.traced(), { args: JSON_ARGS, lines: ['update 1'] })

    // assert
    expect(jsonLines(out)[1]).toEqual({ type: 'update', index: 1, level: 'trace' })
  })

  it('copies the reason an update could not be recorded', () => {
    // arrange
    const step = {
      index: 3, runIndex: 0, seq: 3, at: 0, step: 'save', outcome: 'ok', durationMs: 1, next: { kind: 'end' },
      updateError: 'not JSON', patchesBefore: [], afterGap: false,
    } satisfies PlaybackStep
    const run = { index: 0, runId: 'r', level: 'record', steps: { from: 0, to: 4 }, trailingPatches: [], answers: [] } satisfies PlaybackRun

    // act
    const json = updateJson(step, run)

    // assert
    expect(json).toEqual({ type: 'update', index: 3, level: 'record', updateError: 'not JSON' })
  })

  it('puts command errors on stdout, not stderr', async () => {
    // act
    const { out, err } = await playback(await sessions.linear(), { args: JSON_ARGS, lines: ['bogus'] })

    // assert
    expect(err).toBe('')
    expect(jsonLines(out)[1]).toEqual({ type: 'error', command: 'bogus', message: 'unknown command "bogus"' })
  })
})
