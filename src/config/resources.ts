import { ConfigError } from '../errors.js'
import { isPlainObject, kindOf, messageOf } from '../kinds.js'

interface WithResources {
  readonly resources?: (() => unknown) | undefined
}

/** What the config's `resources()` returns, checked; `{}` when the config has none. */
export async function loadUserResources(config: WithResources): Promise<Record<string, unknown>> {
  if (config.resources === undefined) return {}
  let value: unknown
  try {
    value = await config.resources()
  } catch (error) {
    throw new Error(`resources() failed: ${messageOf(error)}`, { cause: error })
  }
  if (!isPlainObject(value)) {
    throw new ConfigError(`resources() must return a plain object; received: ${kindOf(value)}`)
  }
  if ('signal' in value) {
    throw new ConfigError('resources() must not return "signal": the CLI owns it, so Ctrl+C can always stop the run')
  }
  return value
}

/** The resources for a run: the config's, plus the CLI's `sessionId` (which wins) and `signal`. */
export async function resolveRunResources(
  config: WithResources,
  cli: { readonly sessionId: string; readonly signal: AbortSignal },
): Promise<Record<string, unknown>> {
  return { ...(await loadUserResources(config)), sessionId: cli.sessionId, signal: cli.signal }
}
