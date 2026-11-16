import { loadPlayback, PlaybackUnsupportedStoreError, type Playback } from '@noetaris/harness-recorder'
import type { HarnessCliConfig } from '../../define-config.js'
import { ConfigError } from '../../errors.js'
import type { Io } from '../../io.js'
import { runRepl } from '../../repl.js'
import { playbackHandlers, warningsText } from './commands.js'
import { plural } from './text.js'

export interface PlaybackInput {
  readonly config: HarnessCliConfig
  readonly path: string
  /** `--agent`, if given. */
  readonly agentFlag: string | undefined
  readonly sessionId: string
  readonly json: boolean
}

const IN_MEMORY_HINT = "(an in-memory trace store can't be read from another process)"
/** Warnings listed when the session opens; `warnings` lists them all. */
const OPENING_WARNINGS = 10

/**
 * Opens a recorded session and runs the playback REPL on it. Exit code: 0, or 1 when stdin is not a
 * terminal and a command failed.
 */
export async function playback(input: PlaybackInput, io: Io): Promise<number> {
  const { config, path, sessionId } = input
  const missing = (reason: string): ConfigError => new ConfigError(`${path}: playback: ${reason}`)
  if (!config.sessionStore) throw missing('missing sessionStore')
  if (!config.traceStore) throw missing('missing traceStore')
  const agentId = input.agentFlag ?? config.agent?.id ?? config.agentId
  if (agentId === undefined) throw missing('missing agentId (set agent or agentId in the config, or pass --agent)')

  let pb: Playback
  try {
    pb = await loadPlayback({
      traceStore: config.traceStore,
      sessionStore: config.sessionStore,
      agentId,
      sessionId,
      ...(config.schema !== undefined ? { schema: config.schema } : {}),
      ...(config.version !== undefined ? { version: config.version } : {}),
    })
  } catch (error) {
    if (error instanceof PlaybackUnsupportedStoreError) throw new ConfigError(`${path}: ${error.message}`, { cause: error })
    throw error
  }

  const traced = pb.runs.some((run) => run.level !== undefined)
  if (pb.runs.length === 0) throw new Error(`no records for session ${sessionId} of agent ${agentId} ${IN_MEMORY_HINT}`)

  if (input.json) {
    io.stdout(`${JSON.stringify({ type: 'session', sessionId, agentId, runs: pb.runs.length, steps: pb.steps.length, traced, warnings: pb.warnings })}\n`)
  } else {
    let text = `session ${sessionId}  agent ${agentId}  ·  ${plural(pb.runs.length, 'run')}, ${plural(pb.steps.length, 'step')}\n`
    if (!traced) text += `no trace records for session ${sessionId} of agent ${agentId} ${IN_MEMORY_HINT}; showing session-store runs only\n`
    if (pb.warnings.length > 0) text += warningsText(pb.warnings, OPENING_WARNINGS)
    io.stdout(text)
  }

  const { failed } = await runRepl({ io, json: input.json, handlers: playbackHandlers(pb) })
  return failed && !io.stdinIsTTY ? 1 : 0
}
