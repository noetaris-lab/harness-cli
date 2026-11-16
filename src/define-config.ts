import type { Agent, FieldDefinition, SessionStore } from '@noetaris/harness'
import type { TraceStore } from '@noetaris/harness-recorder'

/**
 * What a `harness.config.*` file provides. Every field is optional; each command checks the ones
 * it needs. Fields accept `undefined` so values read from `process.env` type-check as they are.
 */
export interface HarnessCliConfig {
  /** The agent to drive with `harness debug`. */
  readonly agent?: Agent | undefined
  /** The agent id for `harness playback` when the config has no `agent`. */
  readonly agentId?: string | undefined
  /** The schema given to `createHarness`, so playback merges updates with its reducers. */
  // any: FieldDefinition<T> is invariant in T; a heterogeneous schema needs any
  readonly schema?: Record<string, FieldDefinition<any>> | undefined // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The agent's session store, for playback. Playback needs `loadHistory`. */
  readonly sessionStore?: SessionStore | undefined
  /** Where the recorder writes, for playback. */
  readonly traceStore?: TraceStore | undefined
  /**
   * Resources for each run: `runtime()` slots, an observer, … The CLI adds `sessionId` and
   * `signal`; returning `signal` is an error.
   */
  readonly resources?: (() => Record<string, unknown> | Promise<Record<string, unknown>>) | undefined
  /** Compared with each recorded run's version during playback. */
  readonly version?: string | undefined
  /** Called once when the command ends, whatever the outcome: close pools and clients here. */
  readonly close?: (() => void | Promise<void>) | undefined
}

/** A function that builds the config when a command runs. */
export type HarnessCliConfigFactory = () => HarnessCliConfig | Promise<HarnessCliConfig>

/** The default export of a config file. */
export type HarnessCliConfigInput = HarnessCliConfig | HarnessCliConfigFactory

/** Types a config file's default export. Returns its argument unchanged. */
export function defineConfig(config: HarnessCliConfig): HarnessCliConfig
export function defineConfig(factory: HarnessCliConfigFactory): HarnessCliConfigFactory
export function defineConfig(config: HarnessCliConfigInput): HarnessCliConfigInput {
  return config
}
