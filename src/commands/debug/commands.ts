import type { DebugSession, DebugStop, Snapshot } from '@noetaris/harness'
import { CommandError, FatalError } from '../../errors.js'
import { messageOf } from '../../kinds.js'
import type { ReplHandler, ReplOutput } from '../../repl.js'
import { diffText, fullValue, scopeLine, stateText } from '../playback/text.js'
import { compileCondition } from './condition.js'
import { toJson } from './json.js'
import {
  bannerText, breakpointsText, changeLine, changes, framesText, interruptsText, showText, stopState, userValues,
} from './text.js'

const HELP: readonly { readonly name: string; readonly aliases: readonly string[]; readonly usage: string; readonly summary: string }[] = [
  { name: 'next', aliases: ['n'], usage: 'next', summary: 'run one step of the focused frame (a whole fork)' },
  { name: 'into', aliases: ['i'], usage: 'into', summary: 'enter the fork ahead, holding every branch at its first step' },
  { name: 'continue', aliases: ['c'], usage: 'continue', summary: 'run the focused frame to a breakpoint or its end' },
  { name: 'continue all', aliases: ['ca'], usage: 'continue all', summary: 'release every held frame' },
  { name: 'stop', aliases: [], usage: 'stop', summary: 'end the session' },
  { name: 'break', aliases: [], usage: 'break <step> [when <expr>]', summary: 'stop before a step, when the expression over state is true' },
  { name: 'clear', aliases: [], usage: 'clear <step>', summary: 'remove the breakpoint on a step' },
  { name: 'breaks', aliases: [], usage: 'breaks', summary: 'list the breakpoints' },
  { name: 'show', aliases: [], usage: 'show [--stack]', summary: 'show the stop and the last step' },
  { name: 'state', aliases: [], usage: 'state [before|after|diff] [key]', summary: 'show the state after (or before) the last step, or what it changed' },
  { name: 'update', aliases: [], usage: 'update [key]', summary: "print the last step's update in full" },
  { name: 'set', aliases: [], usage: 'set <key> <json>', summary: 'set a state key of the focused frame' },
  { name: 'frames', aliases: [], usage: 'frames', summary: 'list the frames' },
  { name: 'focus', aliases: [], usage: 'focus <path>', summary: 'focus a held frame (a/b, or top)' },
  { name: 'interrupts', aliases: [], usage: 'interrupts', summary: 'list the interrupts the run waits on' },
  { name: 'answer', aliases: [], usage: 'answer [<id>] <json>', summary: 'answer an interrupt (default: the first one)' },
  { name: 'help', aliases: [], usage: 'help', summary: 'list the commands' },
  { name: 'quit', aliases: [], usage: 'quit', summary: 'stop the session and leave' },
]

const STATE_VIEWS = new Set(['before', 'after', 'diff'])

/** The debugger's view of a session: the stop it is at, the focused frame, and the breakpoints as typed. */
export class DebugRepl {
  /** The stop the REPL is at: the last one a command returned. Set to the start stop before the REPL runs. */
  stop!: DebugStop
  /** The run's failure, once `session.done` rejected. */
  runError: { readonly error: unknown } | undefined
  /** The state after the stop, replaced by `set`. */
  private patched: Snapshot | undefined
  private readonly breakpoints = new Map<string, string | undefined>()

  /** Watches `session.done` from now on, so a failure is never missed. */
  constructor(private readonly session: DebugSession) {
    session.done.then(undefined, (error: unknown) => { this.runError = { error } })
  }

  get ended(): boolean {
    return this.stop.kind === 'end'
  }

  get focus(): readonly string[] {
    return this.stop.kind === 'end' ? [] : this.stop.frame
  }

  /** The output for a stop: its banner, or its JSON line. */
  stopOutput(stop: DebugStop): ReplOutput {
    return { text: bannerText(stop, this.session.frames), json: { type: 'stop', stop: toJson(stop) as Record<string, unknown> } }
  }

  /** The message of the run's failure, as reported. */
  failure(): string | undefined {
    return this.runError !== undefined ? `debug session failed: ${messageOf(this.runError.error)}` : undefined
  }

  handlers(): Record<string, ReplHandler> {
    const h: Record<string, ReplHandler> = {
      next: (args) => { noArgs('next', args); return this.drive(() => this.session.next()) },
      into: (args) => { noArgs('into', args); return this.drive(() => this.session.stepInto()) },
      continue: (args) => {
        if (args.length === 0) return this.drive(() => this.session.continue())
        if (args.length === 1 && args[0] === 'all') return this.drive(() => this.session.continueAll())
        throw new CommandError('continue takes no argument but "all"')
      },
      ca: (args) => { noArgs('ca', args); return this.drive(() => this.session.continueAll()) },
      stop: (args) => {
        noArgs('stop', args)
        if (this.ended) throw new CommandError('the debug session has ended')
        return this.drive(() => this.session.stop())
      },
      break: (args, rest) => this.setBreak(args, rest),
      clear: (args) => {
        if (args.length !== 1) throw new CommandError('usage: clear <step>')
        const step = args[0]!
        if (!this.breakpoints.has(step)) throw new CommandError(`no breakpoint on "${step}"`)
        this.session.clearBreakpoint(step)
        this.breakpoints.delete(step)
        return this.breaksOutput()
      },
      breaks: (args) => { noArgs('breaks', args); return this.breaksOutput() },
      show: (args) => {
        if (args.length > 1 || (args.length === 1 && args[0] !== '--stack')) throw new CommandError('usage: show [--stack]')
        return { text: showText(this.stop, this.session.frames, args[0] === '--stack'), json: { type: 'stop', stop: toJson(this.stop) as Record<string, unknown> } }
      },
      state: (args) => this.state(args),
      update: (args) => this.update(args),
      set: (_args, rest) => this.set(rest),
      frames: (args) => {
        noArgs('frames', args)
        const frames = this.session.frames
        return { text: framesText(frames, this.focus), json: { type: 'frames', focus: this.focus, frames: toJson(frames) } }
      },
      focus: (args) => {
        if (args.length !== 1) throw new CommandError('focus needs a frame path')
        const path = args[0] === 'top' ? [] : args[0]!.split('/')
        return this.moveTo(this.session.focus(path))
      },
      interrupts: (args) => {
        noArgs('interrupts', args)
        if (this.stop.kind !== 'interrupt') throw new CommandError('not at an interrupt')
        return { text: interruptsText(this.stop.pending), json: { type: 'interrupts', pending: toJson(this.stop.pending) } }
      },
      answer: (_args, rest) => this.answer(rest),
      help: () => ({
        text: HELP.map((c) => `  ${c.usage.padEnd(34)}${c.summary}${c.aliases.length > 0 ? ` (${c.aliases.join(', ')})` : ''}\n`).join(''),
        json: { type: 'help', commands: HELP },
      }),
    }
    h['n'] = h['next']!
    h['i'] = h['into']!
    h['c'] = h['continue']!
    // Every command first reports a run that failed since the last one.
    return Object.fromEntries(Object.entries(h).map(([name, handler]) => [name, (args: readonly string[], rest: string) => {
      const failure = this.failure()
      if (failure !== undefined) throw new FatalError(failure)
      return handler(args, rest)
    }]))
  }

  private moveTo(stop: DebugStop): ReplOutput {
    this.stop = stop
    this.patched = undefined
    return this.stopOutput(stop)
  }

  /** Runs a session command; a rejection after the run failed is that failure. */
  private async drive(command: () => Promise<DebugStop>): Promise<ReplOutput> {
    let stop: DebugStop
    try {
      stop = await command()
    } catch (error) {
      const failure = this.failure()
      if (failure !== undefined) throw new FatalError(failure, { cause: error })
      throw error
    }
    return this.moveTo(stop)
  }

  private breaksOutput(): ReplOutput {
    return {
      text: breakpointsText(this.breakpoints),
      json: { type: 'breakpoints', breakpoints: [...this.breakpoints].map(([step, when]) => ({ step, ...(when !== undefined ? { when } : {}) })) },
    }
  }

  private setBreak(args: readonly string[], rest: string): ReplOutput {
    const step = args[0]
    if (step === undefined) throw new CommandError('break needs a step name')
    let when: string | undefined
    if (args.length > 1) {
      if (args[1] !== 'when') throw new CommandError('expected "when <expr>" after the step')
      when = rest.slice(step.length).trim().slice('when'.length).trim()
      if (when === '') throw new CommandError('when needs an expression')
    }
    const condition = when !== undefined ? compileCondition(when) : undefined
    this.session.setBreakpoint(step, condition)
    this.breakpoints.delete(step)
    this.breakpoints.set(step, when)
    return this.breaksOutput()
  }

  private after(): Snapshot {
    return this.patched ?? stopState(this.stop)
  }

  private before(): Snapshot {
    const last = this.stop.last
    if (last === undefined) throw new CommandError('no step has run yet in this frame')
    return last.before
  }

  private state(args: readonly string[]): ReplOutput {
    const rest = [...args]
    const which = rest[0] !== undefined && STATE_VIEWS.has(rest[0]) ? rest.shift()! : 'after'
    const key = rest.shift()
    if (rest.length > 0) throw new CommandError('usage: state [before|after|diff] [key]')
    const scope = this.focus
    if (which === 'diff') {
      if (key !== undefined) throw new CommandError('a key needs before or after')
      const before = this.before()
      const after = this.after()
      return {
        text: scopeLine(scope) + diffText({ known: true, values: userValues(before.values) }, { known: true, values: userValues(after.values) }),
        json: { type: 'diff', scope, changes: toJson(changes(before, after)) },
      }
    }
    const snapshot = which === 'before' ? this.before() : this.after()
    if (key !== undefined) {
      if (!Object.hasOwn(snapshot.values, key)) throw new CommandError(`no key "${key}" in state ${which}`)
      const value = snapshot.values[key]
      return { text: `${fullValue(value)}\n`, json: { type: 'value', which, key, value: toJson(value) } }
    }
    return {
      text: scopeLine(scope) + stateText({ known: true, values: userValues(snapshot.values) }),
      json: { type: 'state', which, scope, values: toJson(snapshot.values), shared: snapshot.shared },
    }
  }

  private update(args: readonly string[]): ReplOutput {
    if (args.length > 1) throw new CommandError('usage: update [key]')
    const last = this.stop.last
    if (last === undefined) throw new CommandError('no step has run yet in this frame')
    const update = last.update
    const key = args[0]
    if (key === undefined) {
      return {
        text: update !== undefined ? `${fullValue(update.values)}\n` : '(none)\n',
        json: { type: 'update', ...(update !== undefined ? { update: toJson(update) } : {}) },
      }
    }
    if (update === undefined || !Object.hasOwn(update.values, key)) throw new CommandError(`no key "${key}" in the update`)
    const value = update.values[key]
    return { text: `${fullValue(value)}\n`, json: { type: 'value', which: 'update', key, value: toJson(value) } }
  }

  private set(rest: string): ReplOutput {
    const match = /^(\S+)\s+([\s\S]+)$/.exec(rest)
    if (match === null) throw new CommandError('set needs a key and a JSON value')
    const key = match[1]!
    const value = parseJson(match[2]!)
    const prior = this.after()
    const next = this.session.setState({ [key]: value })
    this.patched = next
    const existed = Object.hasOwn(userValues(prior.values), key)
    const line = changeLine(
      existed ? { key, op: 'change', before: prior.values[key], after: next.values[key] } : { key, op: 'add', after: next.values[key] },
      new Set(next.shared),
    )
    return { text: `${line}\n`, json: { type: 'set', patch: toJson({ [key]: value }), state: toJson(next) } }
  }

  private answer(rest: string): Promise<ReplOutput> {
    if (rest === '') throw new CommandError('answer needs a JSON value')
    const first = rest.split(/\s+/)[0]!
    const stop = this.stop
    let id: string | undefined
    let text = rest
    if (stop.kind === 'interrupt' && stop.pending.some((p) => p.interruptId === first)) {
      id = first
      text = rest.slice(first.length).trim()
      if (text === '') throw new CommandError('answer needs a JSON value')
    }
    const value = parseJson(text)
    return this.drive(() => this.session.answer(value, id))
  }
}

function noArgs(command: string, args: readonly string[]): void {
  if (args.length > 0) throw new CommandError(`${command} takes no arguments`)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new CommandError(`not JSON: ${messageOf(error)}`)
  }
}
