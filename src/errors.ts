/** Wrong command line: unknown command or flag. Exit code 2. */
export class UsageError extends Error {
  override readonly name = 'UsageError'
}

/** The config file can't be found or is shaped wrong. Exit code 2. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError'
}

/** A REPL command failed (bad argument, unknown key, …). The REPL reports it and goes on. */
export class CommandError extends Error {
  override readonly name = 'CommandError'
}

/** A REPL command found the session unusable: reported like a command error, then the REPL ends. Exit code 1. */
export class FatalError extends Error {
  override readonly name = 'FatalError'
}
