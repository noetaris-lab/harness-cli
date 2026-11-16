import { createInterface } from 'node:readline'
import { CommandError } from './errors.js'
import type { Io } from './io.js'
import { messageOf } from './kinds.js'

/** What a command produced, in both output forms. */
export interface ReplOutput {
  /** Printed as is in text mode (ends with a newline unless empty). */
  readonly text: string
  /** Printed as one JSON line in `--json` mode. */
  readonly json: Record<string, unknown>
}

export type ReplHandler = (args: readonly string[]) => ReplOutput | Promise<ReplOutput>

export interface ReplOptions {
  readonly io: Io
  readonly json: boolean
  readonly handlers: Readonly<Record<string, ReplHandler>>
}

/**
 * Reads commands from `io.stdin`, one per line, until `quit` or the end of input. A command that
 * fails (a {@link CommandError} or anything it throws) is reported and the loop goes on.
 */
export async function runRepl({ io, json, handlers }: ReplOptions): Promise<{ readonly failed: boolean }> {
  const lines = createInterface({ input: io.stdin, terminal: false, crlfDelay: Infinity })
  // On a terminal, Ctrl+C ends the session like the end of input, so close() still runs.
  const onInterrupt = (): void => { lines.close() }
  if (io.stdinIsTTY) process.once('SIGINT', onInterrupt)
  const prompt = (): void => { if (io.stdinIsTTY) io.stdout('> ') }
  let failed = false
  try {
    prompt()
    for await (const raw of lines) {
      const [command, ...args] = raw.trim().split(/\s+/)
      if (command === undefined || command === '') { prompt(); continue }
      if (command === 'quit') break
      try {
        const handler = Object.hasOwn(handlers, command) ? handlers[command] : undefined
        if (handler === undefined) throw new CommandError(`unknown command "${command}"`)
        const output = await handler(args)
        io.stdout(json ? `${JSON.stringify(output.json)}\n` : output.text)
      } catch (error) {
        failed = true
        if (json) io.stdout(`${JSON.stringify({ type: 'error', command, message: messageOf(error) })}\n`)
        else io.stderr(`error: ${messageOf(error)}\n`)
      }
      prompt()
    }
  } finally {
    process.removeListener('SIGINT', onInterrupt)
    lines.close()
  }
  return { failed }
}
