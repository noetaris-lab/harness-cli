import { createInterface } from 'node:readline'
import { CommandError, FatalError } from './errors.js'
import type { Io } from './io.js'
import { messageOf } from './kinds.js'

/** What a command produced, in both output forms. */
export interface ReplOutput {
  /** Printed as is in text mode (ends with a newline unless empty). */
  readonly text: string
  /** Printed as one JSON line in `--json` mode. */
  readonly json: Record<string, unknown>
}

/** `args`: the words after the command; `rest`: the raw text after the command word, trimmed. */
export type ReplHandler = (args: readonly string[], rest: string) => ReplOutput | Promise<ReplOutput>

export interface ReplOptions {
  readonly io: Io
  readonly json: boolean
  readonly handlers: Readonly<Record<string, ReplHandler>>
  /**
   * Called on each SIGINT, with whether a command is running; the reader closes when it returns
   * `'close'`. Without it, SIGINT closes the reader, on a terminal only.
   */
  readonly onInterrupt?: (running: boolean) => 'close' | 'stay'
}

/** The JSON error line of a failed command; `reason` comes from a debug API refusal. */
export function errorJson(command: string | null, error: unknown): Record<string, unknown> {
  const reason = debugReason(error)
  return { type: 'error', command, message: messageOf(error), ...(reason !== undefined ? { reason } : {}) }
}

/** The `reason` of a `DebugCommandError` (matched by name: the config may load its own copy of core). */
function debugReason(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'DebugCommandError') return undefined
  const reason = (error as { reason?: unknown }).reason
  return typeof reason === 'string' ? reason : undefined
}

/**
 * Reads commands from `io.stdin`, one per line, until `quit` or the end of input. A command that
 * fails (a {@link CommandError} or anything it throws) is reported and the loop goes on; a
 * {@link FatalError} is reported, then rethrown.
 */
export async function runRepl({ io, json, handlers, onInterrupt }: ReplOptions): Promise<{ readonly failed: boolean }> {
  const lines = createInterface({ input: io.stdin, terminal: false, crlfDelay: Infinity })
  let running = false
  let closed = false
  const close = (): void => { closed = true; lines.close() }
  // One listener for the whole loop, so a second Ctrl+C is handled too.
  const onSigint = (): void => {
    if ((onInterrupt?.(running) ?? 'close') === 'close') close()
  }
  const listening = onInterrupt !== undefined || io.stdinIsTTY
  if (listening) process.on('SIGINT', onSigint)
  const prompt = (): void => { if (io.stdinIsTTY && !closed) io.stdout('> ') }
  let failed = false
  try {
    prompt()
    for await (const raw of lines) {
      if (closed) break
      const line = raw.trim()
      const [command, ...args] = line.split(/\s+/)
      if (command === undefined || command === '') { prompt(); continue }
      if (command === 'quit') break
      try {
        const handler = Object.hasOwn(handlers, command) ? handlers[command] : undefined
        if (handler === undefined) throw new CommandError(`unknown command "${command}"`)
        running = true
        const output = await handler(args, line.slice(command.length).trim())
        io.stdout(json ? `${JSON.stringify(output.json)}\n` : output.text)
      } catch (error) {
        failed = true
        if (json) io.stdout(`${JSON.stringify(errorJson(command, error))}\n`)
        else io.stderr(`error: ${messageOf(error)}\n`)
        if (error instanceof FatalError) throw error
      } finally {
        running = false
      }
      if (closed) break
      prompt()
    }
  } finally {
    if (listening) process.removeListener('SIGINT', onSigint)
    lines.close()
  }
  return { failed }
}
