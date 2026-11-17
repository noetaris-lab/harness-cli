import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { readInput } from './commands/debug/input.js'
import { debug } from './commands/debug/open.js'
import { inspect } from './commands/inspect.js'
import { playback } from './commands/playback/open.js'
import { ConfigError, UsageError } from './errors.js'
import type { Io } from './io.js'
import { messageOf } from './kinds.js'
import { withConfig } from './run-config.js'

const USAGE = `Usage: harness <command> [config] [options]

Commands:
  inspect [config]                  Load the config and report what it provides
  playback [config] --session <id>  Browse a recorded session, reading commands from stdin
  debug [config] [--session <id>]   Run the agent step by step, reading commands from stdin

[config] is a path to a config file. Default: harness.config.ts, .mts, .js or .mjs
in the current directory, in that order.

Options:
  --env-path <path>   Load environment variables from a file. Repeatable: a later
                      file overrides an earlier one; the shell overrides every file
  --session <id>      The session to open (playback), or to run in (debug; default: a new id)
  --input <json>      The initial state of a debug run, as a JSON object (default: {})
  --input-file <path> The initial state of a debug run, from a JSON file
  --agent <id>        Agent id for playback (default: the config's agent.id or agentId)
  --json              Print results as JSON, one object per line
  -h, --help          Show this help
  -v, --version       Show the version
`

const OPTIONS = {
  'env-path': { type: 'string', multiple: true },
  agent: { type: 'string' },
  session: { type: 'string' },
  input: { type: 'string' },
  'input-file': { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

type Flag = keyof typeof OPTIONS

/** The flags each command reads, besides --help and --version. */
const COMMANDS: Readonly<Record<string, readonly Flag[]>> = {
  inspect: ['env-path', 'agent', 'json'],
  playback: ['env-path', 'agent', 'json', 'session'],
  debug: ['env-path', 'json', 'session', 'input', 'input-file'],
}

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
  const flags = COMMANDS[command]
  if (flags === undefined) return fail(new UsageError(`unknown command "${command}"`), io)
  if (extra.length > 0) return fail(new UsageError(`unexpected argument "${extra[0]}"`), io)
  for (const flag of Object.keys(values) as Flag[]) {
    if (!flags.includes(flag)) return fail(new UsageError(`--${flag} is not used by ${command}`), io)
  }
  const json = values.json === true
  const options = { configPath, envPaths: values['env-path'] ?? [], io, fail: (error: unknown) => fail(error, io) }
  if (command === 'inspect') {
    return withConfig(options, (c) => inspect({ config: c.config, path: c.path, kind: c.kind, form: c.form, agentFlag: values.agent, json }, io))
  }
  if (command === 'debug') {
    let input: Record<string, unknown>
    try {
      input = readInput({ input: values.input, inputFile: values['input-file'] }, io.cwd)
    } catch (error) {
      return fail(error, io)
    }
    return withConfig(options, (c) => debug({ config: c.config, path: c.path, sessionId: values.session, input, json }, io))
  }
  const sessionId = values.session
  if (sessionId === undefined) return fail(new UsageError('missing --session'), io)
  return withConfig(options, (c) => playback({ config: c.config, path: c.path, agentFlag: values.agent, sessionId, json }, io))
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
