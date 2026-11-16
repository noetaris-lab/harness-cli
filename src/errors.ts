/** Wrong command line: unknown command or flag. Exit code 2. */
export class UsageError extends Error {
  override readonly name = 'UsageError'
}

/** The config file can't be found or is shaped wrong. Exit code 2. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError'
}
