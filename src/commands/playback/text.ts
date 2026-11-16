import type { PlaybackRun, PlaybackStep, PlaybackWarning, StateView, UnknownReason } from '@noetaris/harness-recorder'
import { REASONS } from './reasons.js'

/** How many characters a value or a note shows before it is cut. */
const CUT = 120
const LABEL = 11

/** `1 run`, `2 runs`. */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function cut(text: string): string {
  return text.length > CUT ? `${text.slice(0, CUT)}… (+${text.length - CUT} chars)` : text
}

function json(value: unknown, indent?: number): string {
  try {
    const text = JSON.stringify(value, null, indent)
    if (text !== undefined) return text
  } catch {
    // a value JSON cannot hold (BigInt, a cycle): fall through
  }
  return String(value)
}

/** A value on one line: compact JSON, cut after 120 characters. */
export function compactValue(value: unknown): string {
  return cut(json(value))
}

/** A value in full: JSON indented by 2, never cut. */
export function fullValue(value: unknown): string {
  return json(value, 2)
}

/** Equal as JSON; a value JSON cannot hold counts as different. */
function sameJson(a: unknown, b: unknown): boolean {
  try {
    const x = JSON.stringify(a)
    return x !== undefined && x === JSON.stringify(b)
  } catch {
    return false
  }
}

/** A step's name with its branch path, e.g. `b/fetch`. */
function pathOf(step: PlaybackStep): string {
  return [...(step.branchPath ?? []), step.step].join('/')
}

/** The header line of a run in the step list. */
export function runHeader(run: PlaybackRun, warnings: number): string {
  const parts = [`run ${run.index}`, run.runId]
  if (run.level === undefined) {
    parts.push('(not traced)')
  } else {
    parts.push(run.level)
    if (run.version !== undefined) parts.push(`version ${run.version}`)
    if (run.resumedFrom !== undefined) parts.push(`resumed from ${run.resumedFrom}`)
    if (run.continuedFrom !== undefined) parts.push(`continues ${run.continuedFrom}`)
    if (run.branchedFrom !== undefined) parts.push(`branched from ${run.branchedFrom.sessionId}/${run.branchedFrom.runId}`)
    parts.push(`end: ${run.end?.signal ?? '-'}`)
  }
  if (warnings > 0) parts.push(`warnings: ${warnings}`)
  return parts.join('  ')
}

/** One step in the step list. */
export function stepLine(step: PlaybackStep, cursor: boolean): string {
  const flag = step.afterGap ? '!' : step.patchesBefore.length > 0 ? '~' : ' '
  const name = '  '.repeat(step.branchPath?.length ?? 0) + pathOf(step)
  const notes: string[] = []
  if (step.fork !== undefined) notes.push(`branches: ${step.fork.branches.map((b) => `${b.name} ${b.status}`).join(', ')}`)
  if (step.answer !== undefined) notes.push('answered')
  if (step.attemptOf !== undefined) notes.push(`retry of #${step.attemptOf}`)
  if (step.error !== undefined) notes.push(`${step.error.name}: ${step.error.message.split('\n')[0]}`)
  const line = `${cursor ? '>' : ' '}${flag}${String(step.index).padStart(4)}  ${name.padEnd(19)} ${step.outcome.padEnd(10)}${`${step.durationMs}ms`.padStart(7)}`
  return notes.length > 0 ? `${line}   ${cut(notes.join('; '))}` : line
}

/** Why a step's update cannot be shown, or `undefined` when it can. */
export function missingUpdate(step: PlaybackStep, run: PlaybackRun): string | undefined {
  if (run.level === 'trace') return '(not recorded: level trace)'
  if (step.updateError !== undefined) return `(not recorded: ${step.updateError})`
  if (step.update === undefined) return '(none)'
  return undefined
}

const label = (name: string): string => name.padEnd(LABEL)

/** Everything about one step except its state. */
export function showBlock(step: PlaybackStep, run: PlaybackRun, stack: boolean): string {
  const branch = step.branchPath !== undefined && step.branchPath.length > 0 ? `, branch ${step.branchPath.join('/')}` : ''
  const lines = [`#${step.index}  ${pathOf(step)}  (run ${step.runIndex}${branch})`]
  const signal = step.signal !== undefined ? `   signal: ${step.signal}` : ''
  lines.push(`${label('outcome')}${step.outcome}   ${step.durationMs}ms   next: ${compactValue(step.next)}${signal}`)
  if (step.interrupt !== undefined) {
    const parts = [step.interrupt.interruptId]
    if (step.interrupt.prompt !== undefined) parts.push(`prompt: ${compactValue(step.interrupt.prompt)}`)
    else if (step.interrupt.promptError !== undefined) parts.push(`prompt not recorded: ${step.interrupt.promptError}`)
    if (step.answer !== undefined) parts.push(`answered: ${compactValue(step.answer.response)}`)
    lines.push(`${label('interrupt')}${parts.join('  ')}`)
  }
  if (step.patchesBefore.length > 0) {
    lines.push(`${label('patches')}before this step: ${[...new Set(step.patchesBefore.flatMap((p) => p.keys))].join(', ')}`)
  }
  lines.push(`${label('update')}${missingUpdate(step, run) ?? compactValue(step.update)}`)
  if (step.error !== undefined) {
    lines.push(`${label('error')}${step.error.name}: ${step.error.message}`)
    if (stack) lines.push(step.error.stack ?? '(no stack recorded)')
  }
  step.fork?.branches.forEach((b, i) => {
    lines.push(`${label(i === 0 ? 'fork' : '')}${b.name}  ${b.status.padEnd(6)}  touched: ${b.touchedKeys.length > 0 ? b.touchedKeys.join(', ') : '-'}`)
  })
  return `${lines.join('\n')}\n`
}

/** The scope line of a state view. */
export function scopeLine(scope: readonly string[]): string {
  return `scope: ${scope.length === 0 ? 'top level' : scope.join('/')}\n`
}

function unknownLine(reason: UnknownReason): string {
  return `state unknown: ${REASONS[reason]}\n`
}

/** A state, one `key  value` line per key. */
export function stateText(view: StateView): string {
  if (!view.known) return unknownLine(view.reason)
  const entries = Object.entries(view.values)
  if (entries.length === 0) return '(empty)\n'
  return entries.map(([key, value]) => `${key.padEnd(9)} ${compactValue(value)}\n`).join('')
}

export interface DiffChange {
  readonly key: string
  readonly op: 'add' | 'remove' | 'change'
  readonly before?: unknown
  readonly after?: unknown
}

export type Diff =
  | { readonly known: true; readonly changes: readonly DiffChange[] }
  | { readonly known: false; readonly reason: UnknownReason }

/** The keys that differ between two states, in before's key order, then the new keys. */
export function diffStates(before: StateView, after: StateView): Diff {
  if (!before.known) return { known: false, reason: before.reason }
  if (!after.known) return { known: false, reason: after.reason }
  const changes: DiffChange[] = []
  for (const [key, value] of Object.entries(before.values)) {
    if (!(key in after.values)) changes.push({ key, op: 'remove', before: value })
    else if (!sameJson(value, after.values[key])) changes.push({ key, op: 'change', before: value, after: after.values[key] })
  }
  for (const [key, value] of Object.entries(after.values)) {
    if (!(key in before.values)) changes.push({ key, op: 'add', after: value })
  }
  return { known: true, changes }
}

/** The keys that differ between two states, one line each; or why one side is unknown. */
export function diffText(before: StateView, after: StateView): string {
  const diff = diffStates(before, after)
  if (!diff.known) return unknownLine(diff.reason)
  if (diff.changes.length === 0) return '(no change)\n'
  return diff.changes.map((c) => {
    const key = c.key.padEnd(7)
    if (c.op === 'remove') return `- ${key} (removed)\n`
    if (c.op === 'add') return `+ ${key} ${compactValue(c.after)}\n`
    return `~ ${key} ${compactValue(c.before)} → ${compactValue(c.after)}\n`
  }).join('')
}

/** One warning: kind, location, message. */
export function warningLine(warning: PlaybackWarning): string {
  const where = [
    ...(warning.runIndex !== undefined ? [`run ${warning.runIndex}`] : []),
    ...(warning.stepIndex !== undefined ? [`#${warning.stepIndex}`] : []),
  ].join(', ')
  return `  ${warning.kind.padEnd(21)} ${where !== '' ? `${where}: ` : ''}${warning.message}`
}
