/** Where a command reads its input and working directory, and writes its output. */
export interface Io {
  readonly cwd: string
  /** True when stdout is a terminal. */
  readonly isTTY: boolean
  /** Commands for the REPL, one per line. */
  readonly stdin: NodeJS.ReadableStream
  /** True when stdin is a terminal: the REPL then prints a prompt. */
  readonly stdinIsTTY: boolean
  stdout(text: string): void
  stderr(text: string): void
}

/** The real process streams. */
export function processIo(): Io {
  return {
    cwd: process.cwd(),
    isTTY: process.stdout.isTTY === true,
    stdin: process.stdin,
    stdinIsTTY: process.stdin.isTTY === true,
    stdout: (text) => { process.stdout.write(text) },
    stderr: (text) => { process.stderr.write(text) },
  }
}
