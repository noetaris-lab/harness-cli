import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ConfigError, UsageError } from '../../errors.js'
import { isPlainObject, kindOf, messageOf } from '../../kinds.js'

/** The initial state of a debug run, from `--input <json>` or `--input-file <path>`; `{}` without either. */
export function readInput(flags: { readonly input?: string | undefined; readonly inputFile?: string | undefined }, cwd: string): Record<string, unknown> {
  const { input, inputFile } = flags
  if (input !== undefined && inputFile !== undefined) throw new UsageError("--input and --input-file can't be used together")
  if (input === undefined && inputFile === undefined) return {}
  let text: string
  let flag: string
  if (inputFile !== undefined) {
    flag = '--input-file'
    try {
      text = readFileSync(resolve(cwd, inputFile), 'utf8')
    } catch (error) {
      throw new ConfigError(`--input-file: cannot read ${inputFile}: ${messageOf(error)}`, { cause: error })
    }
  } else {
    flag = '--input'
    text = input!
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new UsageError(`${flag} is not JSON: ${messageOf(error)}`)
  }
  if (!isPlainObject(value)) throw new UsageError(`${flag} must be a JSON object; received: ${kindOf(value)}`)
  return value
}
