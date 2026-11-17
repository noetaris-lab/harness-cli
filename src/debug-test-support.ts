import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
import { main } from './main.js'
import { cliRoot, fakeIo, tempDir, writeFiles, type FakeIo } from './test-support.js'

/** The session id every in-process debug run uses, unless a test passes its own args. */
export const SESSION = 's-1'

/** Config text that pushes `close` to the tracker when the CLI closes the config. */
export const CLOSE = `close: () => { globalThis.__cliTest.push('close') }`

export interface DebugCall {
  /** Config fields added after `agent`, as source text. */
  readonly extra?: string
  /** Arguments after `debug <config>`. Default: `--session s-1`. */
  readonly args?: readonly string[]
  /** REPL commands fed to stdin. */
  readonly lines?: readonly string[]
  /** A stdin stream instead of `lines`. */
  readonly stdin?: NodeJS.ReadableStream
  readonly stdinIsTTY?: boolean
  /** Receives `'stdout'` / `'stderr'` on each write, and whatever the config or agent pushes to `globalThis.__cliTest`. */
  readonly events?: string[]
  /** Called with the io before `main` runs, so a test can watch output while the REPL runs. */
  readonly onIo?: (io: FakeIo) => void
}

export interface DebugResult {
  readonly code: number
  readonly out: string
  readonly err: string
}

/**
 * Runs `harness debug` in-process on `agent`. The config is a temp file whose factory returns the
 * agent (handed over through `globalThis.__cliDebug`) plus `extra`.
 */
export async function debug(agent: unknown, call: DebugCall = {}): Promise<DebugResult> {
  ;(globalThis as { __cliDebug?: unknown }).__cliDebug = agent
  const events = call.events ?? []
  ;(globalThis as { __cliTest?: string[] }).__cliTest = events
  const dir = await writeFiles(await tempDir(), {
    'harness.config.mjs': `export default () => ({ agent: globalThis.__cliDebug, ${call.extra ?? ''} })\n`,
  })
  const io = fakeIo(dir, (stream) => { events.push(stream) }, {
    lines: call.lines ?? [],
    stdinIsTTY: call.stdinIsTTY ?? false,
    ...(call.stdin !== undefined ? { stdin: call.stdin } : {}),
  })
  call.onIo?.(io)
  const code = await main(['debug', 'harness.config.mjs', ...(call.args ?? ['--session', SESSION])], io)
  return { code, out: io.out(), err: io.err() }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g

/** Replaces run ids with `<id>` and durations with `Nms`, so expected texts can be exact. */
export function norm(text: string): string {
  return text.replace(UUID, '<id>').replace(/\b\d+ms\b/g, 'Nms')
}

/** The run ids in `text`, in order of appearance. */
export function runIds(text: string): string[] {
  return [...text.matchAll(/run ([0-9a-f-]{36})/g)].map((m) => m[1]!)
}

/** The stdout lines of a `--json` run, parsed. */
export function jsonLines(out: string): Record<string, any>[] { // any: tests read nested fields of API objects
  return out.trimEnd().split('\n').filter((l) => l !== '').map((line) => JSON.parse(line) as Record<string, any>)
}

/** Resolves once `check` passes, polling every millisecond (real timers). */
export async function waitFor(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 2000; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 1))
  }
  throw new Error(`${what} not reached`)
}

// ---------------------------------------------------------------------------
// A fake debug session, for failures a real run can't produce on demand
// ---------------------------------------------------------------------------

const START = { kind: 'step', frame: [], reason: 'start', runId: 'r-1', next: 'plan', state: { values: {}, shared: [] } }
const END = { kind: 'end', runId: 'r-1', outcome: { state: {}, signal: 'stopped' } }

export interface FakeOptions {
  /** `current` rejects with this error instead of giving the start stop. */
  readonly startError?: Error
  /** `done` rejects with this error as soon as the session is created. */
  readonly failAtOpen?: Error
  /** `next()` rejects with this error, and `done` rejects with it too. */
  readonly failOnNext?: Error
  /** `answer()` rejects with this error; `done` stays pending. */
  readonly answerError?: Error
}

export interface Fake {
  /** What a config hands the CLI as `agent`. */
  readonly agent: { readonly id: string; debug(): unknown }
  /** The session methods called, in order. */
  readonly calls: string[]
}

/** An agent whose `debug()` returns a scripted session. */
export function fakeAgent(options: FakeOptions = {}): Fake {
  const calls: string[] = []
  let rejectDone!: (error: unknown) => void
  const done = new Promise((_, reject) => { rejectDone = reject })
  done.catch(() => {}) // the CLI under test may not watch it
  const current = options.startError !== undefined ? Promise.reject(options.startError) : Promise.resolve(START)
  current.catch(() => {})
  const session = {
    sessionId: SESSION,
    get runId() { return 'r-1' },
    current,
    done,
    breakpoints: [],
    frames: [{ frame: [], status: 'held', next: 'plan' }],
    focus: () => { calls.push('focus'); return START },
    next: () => {
      calls.push('next')
      if (options.failOnNext !== undefined) { rejectDone(options.failOnNext); return Promise.reject(options.failOnNext) }
      return Promise.resolve(START)
    },
    stepInto: () => { calls.push('stepInto'); return Promise.resolve(START) },
    continue: () => { calls.push('continue'); return Promise.resolve(END) },
    continueAll: () => { calls.push('continueAll'); return Promise.resolve(END) },
    answer: () => {
      calls.push('answer')
      return options.answerError !== undefined ? Promise.reject(options.answerError) : Promise.resolve(START)
    },
    setState: () => { calls.push('setState'); return { values: {}, shared: [] } },
    setBreakpoint: () => { calls.push('setBreakpoint') },
    clearBreakpoint: () => { calls.push('clearBreakpoint') },
    stop: () => { calls.push('stop'); return Promise.resolve(END) },
  }
  return {
    calls,
    agent: {
      id: 'fake',
      debug: () => {
        if (options.failAtOpen !== undefined) rejectDone(options.failAtOpen)
        return session
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Spawned bin with an open stdin
// ---------------------------------------------------------------------------

/** A temp project whose `harness.config.ts` exports `agent` from the fixture builder `builder(...args)`. */
export async function agentProject(builder: string, args = '', extra = ''): Promise<string> {
  const dir = await tempDir()
  const agents = join(cliRoot, 'src', 'debug-agents.js')
  return writeFiles(dir, {
    'harness.config.ts': [
      `import { ${builder} } from ${JSON.stringify(agents)}`,
      `export default () => ({ agent: ${builder}(${args}).agent, ${extra} })`,
    ].join('\n'),
  })
}

/** Spawns the built bin with stdin left open; the caller writes to and ends it. */
export function spawnBin(args: readonly string[], cwd: string): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, [join(cliRoot, 'dist', 'bin.js'), ...args], { cwd })
}
