import type { Playback, PlaybackRun, PlaybackStep } from '@noetaris/harness-recorder'
import { CommandError } from '../../errors.js'
import type { ReplHandler, ReplOutput } from '../../repl.js'
import { REASONS } from './reasons.js'
import { diffStates, diffText, fullValue, missingUpdate, plural, runHeader, scopeLine, showBlock, stateText, stepLine, warningLine } from './text.js'

/** The `update` command's JSON line. */
export function updateJson(step: PlaybackStep, run: PlaybackRun): Record<string, unknown> {
  return {
    type: 'update',
    index: step.index,
    ...(run.level !== undefined ? { level: run.level } : {}),
    ...(step.update !== undefined ? { update: step.update } : {}),
    ...(step.updateError !== undefined ? { updateError: step.updateError } : {}),
  }
}

const HELP: readonly { readonly name: string; readonly usage: string; readonly summary: string }[] = [
  { name: 'runs', usage: 'runs', summary: 'list the runs of the session' },
  { name: 'steps', usage: 'steps [run <n>]', summary: 'list the steps, or the steps of one run' },
  { name: 'show', usage: 'show [i] [--stack]', summary: 'show a step (default: the current one) and move there' },
  { name: 'next', usage: 'next', summary: 'move to the next step' },
  { name: 'prev', usage: 'prev', summary: 'move to the previous step' },
  { name: 'goto', usage: 'goto <i|name>', summary: 'move to step i, or to the next step with that name' },
  { name: 'state', usage: 'state [before|after|diff] [i] [key]', summary: 'show the state after (or before) a step, or what it changed' },
  { name: 'update', usage: 'update [i]', summary: "print a step's update in full" },
  { name: 'warnings', usage: 'warnings [i]', summary: 'list the warnings, or those of step i' },
  { name: 'help', usage: 'help', summary: 'list the commands' },
  { name: 'quit', usage: 'quit', summary: 'end the session' },
]

/** Formats the warnings block: `warnings (N):` and one line per warning, or `(no warnings)`. */
export function warningsText(warnings: Playback['warnings'], limit = Infinity): string {
  if (warnings.length === 0) return '(no warnings)\n'
  const shown = warnings.slice(0, limit).map((w) => `${warningLine(w)}\n`).join('')
  const more = warnings.length > limit ? `  … ${warnings.length - limit} more, type "warnings"\n` : ''
  return `warnings (${warnings.length}):\n${shown}${more}`
}

/** The REPL commands over one playback. The cursor starts at step 0 (none when there are no steps). */
export function playbackHandlers(pb: Playback): Record<string, ReplHandler> {
  let cursor: number | undefined = pb.steps.length > 0 ? 0 : undefined
  const warningsOfRun = (index: number): number => pb.warnings.filter((w) => w.runIndex === index).length
  const runOf = (step: PlaybackStep): PlaybackRun => pb.runs[step.runIndex]!

  function index(arg: string): number {
    if (pb.steps.length === 0) throw new CommandError('no steps in this session')
    if (!/^\d+$/.test(arg)) throw new CommandError(`not a step index: "${arg}"`)
    const i = Number(arg)
    if (i >= pb.steps.length) throw new CommandError(`no step ${i}: the session has ${plural(pb.steps.length, 'step')}`)
    return i
  }
  function current(): number {
    if (cursor === undefined) throw new CommandError('no steps in this session')
    return cursor
  }
  function noArgs(command: string, args: readonly string[]): void {
    if (args.length > 0) throw new CommandError(`${command} takes no arguments`)
  }
  function moveTo(i: number): ReplOutput {
    cursor = i
    const step = pb.steps[i]!
    return { text: `${stepLine(step, true)}\n`, json: { type: 'step', cursor: i, step } }
  }

  return {
    runs(args) {
      noArgs('runs', args)
      return { text: pb.runs.map((r) => `${runHeader(r, warningsOfRun(r.index))}\n`).join(''), json: { type: 'runs', runs: pb.runs } }
    },

    steps(args) {
      let runs = pb.runs
      if (args.length > 0) {
        if (args.length !== 2 || args[0] !== 'run' || !/^\d+$/.test(args[1]!)) throw new CommandError('usage: steps [run <n>]')
        const n = Number(args[1])
        const run = pb.runs[n]
        if (run === undefined) throw new CommandError(`no run ${n}: the session has ${plural(pb.runs.length, 'run')}`)
        runs = [run]
      }
      let text = ''
      const steps: PlaybackStep[] = []
      for (const run of runs) {
        text += `${runHeader(run, warningsOfRun(run.index))}\n`
        for (const step of pb.steps.slice(run.steps.from, run.steps.to)) {
          text += `${stepLine(step, step.index === cursor)}\n`
          steps.push(step)
        }
      }
      return { text, json: { type: 'steps', steps } }
    },

    show(args) {
      const stack = args.includes('--stack')
      const rest = args.filter((a) => a !== '--stack')
      if (rest.length > 1) throw new CommandError('usage: show [i] [--stack]')
      const i = rest[0] !== undefined ? index(rest[0]) : current()
      cursor = i
      const step = pb.steps[i]!
      return { text: showBlock(step, runOf(step), stack), json: { type: 'step', cursor: i, step } }
    },

    next(args) {
      noArgs('next', args)
      const i = current()
      if (i + 1 >= pb.steps.length) throw new CommandError('already at the last step')
      return moveTo(i + 1)
    },

    prev(args) {
      noArgs('prev', args)
      const i = current()
      if (i === 0) throw new CommandError('already at the first step')
      return moveTo(i - 1)
    },

    goto(args) {
      if (args.length !== 1) throw new CommandError('usage: goto <i|name>')
      const target = args[0]!
      if (/^\d+$/.test(target)) return moveTo(index(target))
      const from = current()
      const found = pb.steps.find((s) => s.index > from && s.step === target)
      if (found === undefined) throw new CommandError(`no step "${target}" after #${from}`)
      return moveTo(found.index)
    },

    state(args) {
      const rest = [...args]
      const first = rest[0]
      const named = first === 'before' || first === 'after' || first === 'diff'
      if (named) rest.shift()
      const which = named ? first : 'after'
      const i = rest[0] !== undefined && /^\d+$/.test(rest[0]) ? index(rest.shift()!) : current()
      const key = rest.shift()
      if (rest.length > 0) throw new CommandError('usage: state [before|after|diff] [i] [key]')
      if (key !== undefined && which === 'diff') throw new CommandError('a key needs before or after')
      const view = pb.stateAt(i)
      if (which === 'diff') {
        cursor = i
        return {
          text: scopeLine(view.scope) + diffText(view.before, view.after),
          json: { type: 'diff', index: i, scope: view.scope, ...diffStates(view.before, view.after) },
        }
      }
      const side = view[which]
      if (key === undefined) {
        cursor = i
        return { text: scopeLine(view.scope) + stateText(side), json: { type: 'state', index: i, which, scope: view.scope, view: side } }
      }
      if (!side.known) throw new CommandError(`state ${which} #${i} is unknown: ${REASONS[side.reason]}`)
      if (!Object.hasOwn(side.values, key)) throw new CommandError(`no key "${key}" in state ${which} #${i}`)
      const value = side.values[key]
      cursor = i
      return { text: `${fullValue(value)}\n`, json: { type: 'value', index: i, which, key, value } }
    },

    update(args) {
      if (args.length > 1) throw new CommandError('usage: update [i]')
      const i = args[0] !== undefined ? index(args[0]) : current()
      cursor = i
      const step = pb.steps[i]!
      const run = runOf(step)
      return { text: `${missingUpdate(step, run) ?? fullValue(step.update)}\n`, json: updateJson(step, run) }
    },

    warnings(args) {
      if (args.length > 1) throw new CommandError('usage: warnings [i]')
      const i = args[0] !== undefined ? index(args[0]) : undefined
      const list = i !== undefined ? pb.warnings.filter((w) => w.stepIndex === i) : pb.warnings
      return { text: warningsText(list), json: { type: 'warnings', warnings: list } }
    },

    help(args) {
      noArgs('help', args)
      return {
        text: HELP.map((c) => `  ${c.usage.padEnd(36)} ${c.summary}\n`).join(''),
        json: { type: 'help', commands: HELP },
      }
    },
  }
}
