import type { HarnessCliConfig } from './define-config.js'
import { loadEnvPaths } from './config/env.js'
import { findConfig, type FoundConfig } from './config/find.js'
import { loadConfig, type LoadedConfig } from './config/load.js'
import { validateConfig } from './config/validate.js'
import type { Io } from './io.js'
import { isObject, messageOf } from './kinds.js'

/** A loaded, validated config and where it came from. */
export interface ConfigContext {
  readonly config: HarnessCliConfig
  readonly path: string
  readonly kind: 'ts' | 'js'
  readonly form: 'object' | 'factory'
}

export interface WithConfigOptions {
  /** The `[config]` argument, if given. */
  readonly configPath: string | undefined
  readonly envPaths: readonly string[]
  readonly io: Io
  /** Reports an error and gives its exit code. */
  readonly fail: (error: unknown) => number
}

/**
 * Loads env files and the config, validates it, and runs `body`. Once the config's factory has
 * returned, `close()` runs whatever happens; a failing `close()` turns success into exit 1.
 */
export async function withConfig(options: WithConfigOptions, body: (context: ConfigContext) => Promise<number>): Promise<number> {
  const { io, fail } = options
  let found: FoundConfig
  let loaded: LoadedConfig
  try {
    loadEnvPaths(options.envPaths, io.cwd)
    found = findConfig(options.configPath, io.cwd)
    loaded = await loadConfig(found)
  } catch (error) {
    return fail(error)
  }

  let code: number
  try {
    const config = validateConfig(loaded.raw, found.path)
    code = await body({ config, path: found.path, kind: found.kind, form: loaded.form })
  } catch (error) {
    code = fail(error)
  }
  return closeConfig(loaded.raw, code, io)
}

async function closeConfig(raw: unknown, code: number, io: Io): Promise<number> {
  if (!isObject(raw) || typeof raw['close'] !== 'function') return code
  try {
    await (raw['close'] as () => unknown)()
    return code
  } catch (error) {
    io.stderr(`error: close() failed: ${messageOf(error)}\n`)
    return code === 0 ? 1 : code
  }
}
