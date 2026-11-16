import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { loadEnvPaths } from './config/env.js'
import { findConfig, type FoundConfig } from './config/find.js'
import { loadConfig, type LoadedConfig } from './config/load.js'
import { validateConfig } from './config/validate.js'
import { inspect } from './commands/inspect.js'
import { ConfigError, UsageError } from './errors.js'
import type { Io } from './io.js'
import { isObject, messageOf } from './kinds.js'

const USAGE = `Usage: harness <command> [config] [options]

Commands:
  inspect [config]    Load the config and report what it provides

[config] is a path to a config file. Default: harness.config.ts, .mts, .js or .mjs
in the current directory, in that order.

Options:
  --env-path <path>   Load environment variables from a file. Repeatable: a later
                      file overrides an earlier one; the shell overrides every file
  --agent <id>        Agent id for playback (default: the config's agent.id or agentId)
  --json              Print results as JSON, one object per line
  -h, --help          Show this help
  -v, --version       Show the version
`

const OPTIONS = {
  'env-path': { type: 'string', multiple: true },
  agent: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

/** Runs the CLI. Writes only through `io`; returns the exit code: 0 ok, 1 runtime error, 2 usage or config error. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true })
  } catch (error) {
    return fail(new UsageError(messageOf(error)), io)
  }
  const { values, positionals } = parsed
  if (values.help === true) {
    io.stdout(USAGE)
    return 0
  }
  if (values.version === true) {
    io.stdout(`${packageVersion()}\n`)
    return 0
  }

  const [command, configPath, ...extra] = positionals
  if (command === undefined) return fail(new UsageError('missing command'), io)
  if (command !== 'inspect') return fail(new UsageError(`unknown command "${command}"`), io)
  if (extra.length > 0) return fail(new UsageError(`unexpected argument "${extra[0]}"`), io)

  let found: FoundConfig
  let loaded: LoadedConfig
  try {
    loadEnvPaths(values['env-path'] ?? [], io.cwd)
    found = findConfig(configPath, io.cwd)
    loaded = await loadConfig(found)
  } catch (error) {
    return fail(error, io)
  }

  // From here on the factory has run, so close() runs whatever happens.
  let code: number
  try {
    const config = validateConfig(loaded.raw, found.path)
    code = await inspect(
      { config, path: found.path, kind: found.kind, form: loaded.form, agentFlag: values.agent, json: values.json === true },
      io,
    )
  } catch (error) {
    code = fail(error, io)
  }
  return closeConfig(loaded.raw, code, io)
}

/** Calls the config's close() when it is a function. A failing close turns success into exit 1. */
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

/** Reports an error and gives its exit code. */
function fail(error: unknown, io: Io): number {
  if (error instanceof UsageError) {
    io.stderr(`error: ${error.message}\n\n${USAGE}`)
    return 2
  }
  io.stderr(`error: ${messageOf(error)}\n`)
  return error instanceof ConfigError ? 2 : 1
}

function packageVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
  return pkg.version
}
