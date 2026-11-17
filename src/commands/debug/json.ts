/**
 * A copy of `value` that `JSON.stringify` can always print: an `Error` becomes
 * `{ name, message, stack? }`, a bigint its decimal string, and a reference back to an object that
 * contains it the string `"[Circular]"`. Everything else is left for `JSON.stringify` to treat as usual.
 */
export function toJson(value: unknown): unknown {
  return walk(value, [])
}

function walk(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value === 'bigint') return String(value)
  if (value instanceof Error) {
    return { name: value.name, message: value.message, ...(typeof value.stack === 'string' ? { stack: value.stack } : {}) }
  }
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.includes(value)) return '[Circular]'
  const toJSON = (value as { toJSON?: unknown }).toJSON
  if (typeof toJSON === 'function') return walk(toJSON.call(value), ancestors)
  const inside = [...ancestors, value]
  if (Array.isArray(value)) return value.map((item) => walk(item, inside))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) out[key] = walk(item, inside)
  return out
}
