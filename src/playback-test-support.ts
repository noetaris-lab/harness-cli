import { loadPlayback, type Playback } from '@noetaris/harness-recorder'
import { main } from './main.js'
import { AGENT_ID, SESSION_ID, type RecordedSession } from './playback-sessions.js'
import { fakeIo, tempDir, writeFiles } from './test-support.js'

export interface PlaybackCall {
  /** Config fields added after the session's stores and `agentId: 'notes'`, as source text. */
  readonly extra?: string
  /** Arguments after `playback <config>`. Default: `--session s-42`. */
  readonly args?: readonly string[]
  /** REPL commands fed to stdin. */
  readonly lines?: readonly string[]
  readonly stdinIsTTY?: boolean
  /** Receives `'stdout'` / `'stderr'` on each write, and whatever the config pushes to `globalThis.__cliTest`. */
  readonly events?: string[]
}

export interface PlaybackResult {
  readonly code: number
  readonly out: string
  readonly err: string
}

/**
 * Runs `harness playback` in-process on `session`. The config is a temp file whose factory returns
 * the session's stores (handed over through `globalThis.__cliPlayback`) plus `extra`.
 */
export async function playback(session: RecordedSession, call: PlaybackCall = {}): Promise<PlaybackResult> {
  ;(globalThis as { __cliPlayback?: RecordedSession }).__cliPlayback = session
  const events = call.events ?? []
  ;(globalThis as { __cliTest?: string[] }).__cliTest = events
  const dir = await writeFiles(await tempDir(), {
    'harness.config.mjs': `export default () => ({ ...globalThis.__cliPlayback, agentId: '${AGENT_ID}', ${call.extra ?? ''} })\n`,
  })
  const io = fakeIo(dir, (stream) => { events.push(stream) }, {
    lines: call.lines ?? [],
    stdinIsTTY: call.stdinIsTTY ?? false,
  })
  const code = await main(['playback', 'harness.config.mjs', ...(call.args ?? ['--session', SESSION_ID])], io)
  return { code, out: io.out(), err: io.err() }
}

/** The playback API's own view of `session`, to build expected output from (run ids, durations). */
export function load(session: RecordedSession, version?: string): Promise<Playback> {
  return loadPlayback({ ...session, agentId: AGENT_ID, sessionId: SESSION_ID, ...(version !== undefined ? { version } : {}) })
}

/** A duration as the step list prints it: right-aligned in 7 columns. */
export const ms = (pb: Playback, index: number): string => `${pb.steps[index]!.durationMs}ms`.padStart(7)

/** The stdout lines of a `--json` run, parsed. */
export function jsonLines(out: string): Record<string, unknown>[] {
  return out.trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
}

/** The first line of the opening summary. */
export const summary = (runs: number, steps: number): string =>
  `session ${SESSION_ID}  agent ${AGENT_ID}  ·  ${runs} run${runs === 1 ? '' : 's'}, ${steps} step${steps === 1 ? '' : 's'}`

/** One step-list line, as the design lays it out: mark (cursor + flag), index, name, outcome, duration, note. */
export function row(pb: Playback, mark: string, index: number, name: string, outcome = 'ok', note?: string): string {
  return `${mark}${String(index).padStart(4)}  ${name.padEnd(20)}${outcome.padEnd(10)}${ms(pb, index)}${note !== undefined ? `   ${note}` : ''}`
}
