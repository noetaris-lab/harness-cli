import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { ConfigError } from '../errors.js'
import { messageOf } from '../kinds.js'

/**
 * Loads env files into `process.env`. A later file overrides an earlier one; a variable already
 * set in the environment is never overridden. (Calling `process.loadEnvFile` per file would make
 * the first file win instead, since it skips keys that are already set.)
 */
export function loadEnvPaths(paths: readonly string[], cwd: string): void {
  const merged: Record<string, string> = {}
  for (const given of paths) {
    let text: string
    try {
      text = readFileSync(resolve(cwd, given), 'utf8')
    } catch (error) {
      throw new ConfigError(`cannot read env file ${given}: ${messageOf(error)}`)
    }
    Object.assign(merged, parseEnv(text))
  }
  for (const [key, value] of Object.entries(merged)) {
    if (!(key in process.env)) process.env[key] = value
  }
}
