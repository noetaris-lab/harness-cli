import { randomUUID } from 'node:crypto'
import { resolveRunResources } from '../../config/resources.js'
import type { HarnessCliConfig } from '../../define-config.js'
import { ConfigError, FatalError } from '../../errors.js'
import type { Io } from '../../io.js'
import { errorJson, runRepl } from '../../repl.js'
import { DebugRepl } from './commands.js'
import { toJson } from './json.js'
import { bannerText } from './text.js'

export interface DebugInput {
  readonly config: HarnessCliConfig
  readonly path: string
  /** `--session`, if given; a new id otherwise. */
  readonly sessionId: string | undefined
  /** The initial state, from `--input` / `--input-file`. */
  readonly input: Record<string, unknown>
  readonly json: boolean
}

/**
 * Runs the config's agent under the debugger, driven by REPL commands. Exit code: 0; 1 when the run
 * itself failed, or when stdin is not a terminal and a command failed.
 */
export async function debug(input: DebugInput, io: Io): Promise<number> {
  const { config, path, json } = input
  const agent = config.agent
  if (!agent) throw new ConfigError(`${path}: debug: missing agent`)
  const sessionId = input.sessionId ?? randomUUID()
  // Ctrl+C aborts this: the session ends, wherever it is.
  const controller = new AbortController()
  const resources = await resolveRunResources(config, { sessionId, signal: controller.signal })

  const session = agent.debug(input.input, resources)
  const repl = new DebugRepl(session)
  const first = await session.current
  repl.stop = first

  if (json) {
    io.stdout(`${JSON.stringify({ type: 'session', sessionId, agentId: agent.id, stop: toJson(first) })}\n`)
  } else {
    io.stdout(`session ${sessionId}  agent ${agent.id}\n${bannerText(first, session.frames)}`)
  }

  let failed: boolean
  try {
    ;({ failed } = await runRepl({
      io,
      json,
      handlers: repl.handlers(),
      onInterrupt: (running) => {
        // On a terminal, Ctrl+C stops a running command and the REPL goes on; at the prompt it leaves.
        // On a pipe, it stops the run and leaves.
        if (io.stdinIsTTY && !running) return 'close'
        controller.abort()
        return io.stdinIsTTY ? 'stay' : 'close'
      },
    }))
  } catch (error) {
    if (error instanceof FatalError) return 1 // the REPL has reported it
    throw error
  }

  const failure = repl.failure()
  if (failure !== undefined) {
    if (json) io.stdout(`${JSON.stringify(errorJson(null, new Error(failure)))}\n`)
    else io.stderr(`error: ${failure}\n`)
    return 1
  }
  if (!repl.ended) await session.stop().catch(() => {})
  return failed && !io.stdinIsTTY ? 1 : 0
}
