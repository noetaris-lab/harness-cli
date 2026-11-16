/** Where a command reads its working directory and writes its output. */
export interface Io {
  readonly cwd: string
  /** True when stdout is a terminal. */
  readonly isTTY: boolean
  stdout(text: string): void
  stderr(text: string): void
}

/** The real process streams. */
export function processIo(): Io {
  return {
    cwd: process.cwd(),
    isTTY: process.stdout.isTTY === true,
    stdout: (text) => { process.stdout.write(text) },
    stderr: (text) => { process.stderr.write(text) },
  }
}
