import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import type { Io } from './io.js'

/** The `cli/` package root. */
export const cliRoot = fileURLToPath(new URL('..', import.meta.url))

/** A fixture project under `test/fixtures/`. */
export const fixture = (name: string): string => join(cliRoot, 'test', 'fixtures', name)

export interface FakeIo extends Io {
  out(): string
  err(): string
}

export interface FakeIoOptions {
  /** Lines fed to stdin, each followed by a newline. Default: none (stdin ends at once). */
  readonly lines?: readonly string[]
  readonly stdinIsTTY?: boolean
  /** A stdin stream to use instead of `lines` (e.g. a PassThrough the test keeps open). */
  readonly stdin?: NodeJS.ReadableStream
}

/** Captures output; `onWrite` sees every stdout write (to order it against other events). */
export function fakeIo(cwd: string, onWrite?: (stream: 'stdout' | 'stderr') => void, options: FakeIoOptions = {}): FakeIo {
  let out = ''
  let err = ''
  return {
    cwd,
    isTTY: false,
    stdin: options.stdin ?? Readable.from((options.lines ?? []).map((line) => `${line}\n`)),
    stdinIsTTY: options.stdinIsTTY ?? false,
    stdout: (text) => { out += text; onWrite?.('stdout') },
    stderr: (text) => { err += text; onWrite?.('stderr') },
    out: () => out,
    err: () => err,
  }
}

/**
 * A fresh directory under `cli/.tmp/`, so configs written there resolve the linked packages
 * and are ES modules (`cli/package.json` has `"type": "module"`).
 */
export async function tempDir(): Promise<string> {
  await mkdir(join(cliRoot, '.tmp'), { recursive: true })
  return mkdtemp(join(cliRoot, '.tmp', 'case-'))
}

/** Writes `files` (name → content) into `dir`; returns `dir`. */
export async function writeFiles(dir: string, files: Record<string, string>): Promise<string> {
  for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
  return dir
}

/** Events pushed by fixture configs (`globalThis.__cliTest`). */
export function tracker(): string[] {
  const events: string[] = []
  ;(globalThis as { __cliTest?: string[] }).__cliTest = events
  return events
}

export interface BinResult {
  /** null when the process was killed by the timeout. */
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

/** Runs the built `dist/bin.js` with `input` on stdin; kills it after `timeoutMs`. Env keys set to undefined are removed. */
export function runBin(
  args: readonly string[],
  options: { cwd: string; env?: Record<string, string | undefined>; timeoutMs?: number; input?: string },
): Promise<BinResult> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...process.env, ...options.env })) if (v !== undefined) env[k] = v
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(cliRoot, 'dist', 'bin.js'), ...args], { cwd: options.cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString() })
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString() })
    child.stdin.end(options.input ?? '')
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 8000)
    child.on('error', reject)
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }) })
  })
}
