import { existsSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { ConfigError } from '../errors.js'

export const DEFAULT_CONFIG_FILES = [
  'harness.config.ts',
  'harness.config.mts',
  'harness.config.js',
  'harness.config.mjs',
] as const

const EXTENSIONS: Record<string, 'ts' | 'js'> = { '.ts': 'ts', '.mts': 'ts', '.js': 'js', '.mjs': 'js' }

export interface FoundConfig {
  /** Absolute path. */
  readonly path: string
  readonly kind: 'ts' | 'js'
}

/** The config file: `given` (relative to `cwd`), else the first default file that exists in `cwd`. */
export function findConfig(given: string | undefined, cwd: string): FoundConfig {
  if (given !== undefined) {
    const path = resolve(cwd, given)
    const kind = EXTENSIONS[extname(path)]
    if (kind === undefined) {
      throw new ConfigError(`unsupported config file ${given}: use a .ts, .mts, .js or .mjs file`)
    }
    if (!existsSync(path)) throw new ConfigError(`config file not found: ${given}`)
    return { path, kind }
  }
  for (const name of DEFAULT_CONFIG_FILES) {
    const path = resolve(cwd, name)
    if (existsSync(path)) return { path, kind: EXTENSIONS[extname(name)]! }
  }
  throw new ConfigError(`no config file found in ${cwd}: looked for ${DEFAULT_CONFIG_FILES.join(', ')}`)
}
