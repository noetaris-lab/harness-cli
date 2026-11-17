import type { DebugFrame, DebugStop, PendingInterrupt, SettledStep, Snapshot } from '@noetaris/harness'
import { compactValue, diffStates, type DiffChange } from '../playback/text.js'

/** The keys the loop keeps for itself; text views leave them out, as playback does. */
const FRAMEWORK_KEYS = new Set(['$error', '$interrupt', '$interruptResponses'])
/** Diff lines a banner shows before pointing at `state diff`. */
const BANNER_DIFF = 10

/** The user's keys of a state: the framework keys left out. */
export function userValues(values: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !FRAMEWORK_KEYS.has(key)))
}

/** A frame path as the CLI writes it: `a/b`. */
export const pathText = (frame: readonly string[]): string => frame.join('/')

/** `top level`, or `branch a/b`. */
export function frameLabel(frame: readonly string[]): string {
  return frame.length === 0 ? 'top level' : `branch ${pathText(frame)}`
}

/** The state after the stop: a snapshot for step and interrupt stops, the outcome's state at the end. */
export function stopState(stop: DebugStop): Snapshot {
  return stop.kind === 'end' ? { values: stop.outcome.state, shared: [] } : stop.state
}

/** The changes from `before` to `after`, over the user's keys. */
export function changes(before: Snapshot, after: Snapshot): readonly DiffChange[] {
  const diff = diffStates({ known: true, values: userValues(before.values) }, { known: true, values: userValues(after.values) })
  return diff.known ? diff.changes : []
}

/** One diff line, as playback prints it; ` (shared)` after a value that may have changed since it was copied. */
export function changeLine(change: DiffChange, shared: ReadonlySet<string>): string {
  const key = change.key.padEnd(7)
  const mark = shared.has(change.key) ? ' (shared)' : ''
  if (change.op === 'remove') return `- ${key} (removed)${mark}`
  if (change.op === 'add') return `+ ${key} ${compactValue(change.after)}${mark}`
  return `~ ${key} ${compactValue(change.before)} → ${compactValue(change.after)}${mark}`
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const e = error as { name?: unknown; message?: unknown }
    return `${String(e.name ?? 'Error')}: ${String(e.message)}`
  }
  return String(error)
}

function lastLine(stop: DebugStop, last: SettledStep): string {
  const name = stop.kind === 'step' && stop.frame.length > 0 ? `${pathText(stop.frame)}/${last.name}` : last.name
  const signal = last.signal !== undefined ? `  signal: ${last.signal}` : ''
  return `last  ${name.padEnd(12)} ${last.outcome.padEnd(10)} ${last.durationMs}ms  next: ${compactValue(last.next)}${signal}`
}

/** The banner printed at every stop: where it stopped, the last step and what it changed, what runs next. */
export function bannerText(stop: DebugStop, frames: readonly DebugFrame[]): string {
  const lines: string[] = []
  if (stop.kind === 'end') {
    lines.push(`ended: ${stop.outcome.signal ?? '(none)'}  ·  run ${stop.runId}`)
  } else {
    const reason = stop.kind === 'interrupt' ? 'interrupt' : stop.reason
    lines.push(`stopped: ${reason}  ·  ${frameLabel(stop.frame)}  ·  run ${stop.runId}`)
  }
  if (stop.kind === 'step') {
    if (stop.conditionError !== undefined) lines.push(`condition threw: ${errorText(stop.conditionError)}`)
    if (stop.reason === 'branch-end' && stop.ended !== undefined) lines.push(`frame ${pathText(stop.ended.frame)} ended: ${stop.ended.outcome}`)
    if (stop.reason === 'fork-entry') {
      const parent = stop.frame.slice(0, -1)
      const siblings = frames.filter((f) => f.frame.length === stop.frame.length && parent.every((s, i) => f.frame[i] === s))
      lines.push(`frames: ${siblings.map((f) => `${pathText(f.frame)} ${f.status}`).join(', ')}`)
    }
  }
  const last = stop.last
  if (last !== undefined) {
    lines.push(lastLine(stop, last))
    const after = stopState(stop)
    const shared = new Set([...last.before.shared, ...after.shared])
    const diff = changes(last.before, after)
    for (const change of diff.slice(0, BANNER_DIFF)) lines.push(`  ${changeLine(change, shared)}`)
    if (diff.length > BANNER_DIFF) lines.push(`  … ${diff.length - BANNER_DIFF} more, type "state diff"`)
    if (last.error !== undefined) lines.push(`error  ${errorText(last.error)}`)
  }
  if (stop.kind === 'interrupt') {
    lines.push(`interrupt  ${stop.interruptId}  prompt: ${compactValue(stop.prompt)}`)
    if (stop.pending.length > 1) lines.push(`pending    ${stop.pending.length} — type "interrupts" or "answer <id> <json>"`)
  }
  if (stop.kind === 'step') lines.push(`next  ${stop.next}`)
  return `${lines.join('\n')}\n`
}

/** `show`: the banner, then the last step's update, its stack (with `--stack`) and its fork branches. */
export function showText(stop: DebugStop, frames: readonly DebugFrame[], stack: boolean): string {
  let text = bannerText(stop, frames)
  const last = stop.last
  if (last === undefined) return text
  text += `update  ${last.update !== undefined ? compactValue(last.update.values) : '(none)'}\n`
  if (stack && last.error !== undefined) {
    const trace = (last.error as { stack?: unknown }).stack
    text += typeof trace === 'string' ? `${trace}\n` : '(no stack recorded)\n'
  }
  for (const branch of last.fork?.branches ?? []) {
    text += `fork  ${branch.name}  ${branch.status}  touched: ${branch.touchedKeys.length > 0 ? branch.touchedKeys.join(', ') : '-'}\n`
  }
  return text
}

/** The frame tree: `*` on the focused frame, 2 spaces per depth. */
export function framesText(frames: readonly DebugFrame[], focus: readonly string[]): string {
  return frames.map((f) => {
    const mark = f.frame.length === focus.length && f.frame.every((s, i) => s === focus[i]) ? '*' : ' '
    const label = f.frame.length === 0 ? 'top level' : pathText(f.frame)
    const next = f.status === 'held' && f.next !== undefined ? `  next: ${f.next}` : ''
    return `${mark} ${'  '.repeat(f.frame.length)}${label}  ${f.status}${next}\n`
  }).join('')
}

/** The interrupts a paused run waits on. */
export function interruptsText(pending: readonly PendingInterrupt[]): string {
  return pending.map((p) => `  ${p.interruptId}  ${frameLabel(p.frame)}  prompt: ${compactValue(p.prompt)}\n`).join('')
}

/** The breakpoints, as the user typed them. */
export function breakpointsText(breakpoints: ReadonlyMap<string, string | undefined>): string {
  if (breakpoints.size === 0) return '(none)\n'
  return [...breakpoints].map(([step, when]) => `  ${step}${when !== undefined ? `  when ${when}` : ''}\n`).join('')
}
