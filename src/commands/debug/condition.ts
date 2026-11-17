import { CommandError } from '../../errors.js'
import { messageOf } from '../../kinds.js'

/** A breakpoint condition: a JavaScript expression over `state`, compiled once when it is set. */
export function compileCondition(expression: string): (state: Readonly<Record<string, unknown>>) => unknown {
  try {
    // The expression is typed by the user driving their own agent in this process.
    return new Function('state', `return (${expression}\n)`) as (state: Readonly<Record<string, unknown>>) => unknown
  } catch (error) {
    throw new CommandError(`bad condition: ${messageOf(error)}`)
  }
}
