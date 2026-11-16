import type { HarnessCliConfig } from '../define-config.js'
import { ConfigError } from '../errors.js'
import { isObject, isPlainObject, kindOf } from '../kinds.js'

export const CONFIG_KEYS = [
  'agent', 'agentId', 'schema', 'sessionStore', 'traceStore', 'resources', 'version', 'close',
] as const

type Check = { readonly expected: string; readonly ok: (value: unknown) => boolean }

const hasFunctions = (value: unknown, ...names: string[]): boolean =>
  isObject(value) && names.every((name) => typeof value[name] === 'function')
const nonEmptyString = (value: unknown): boolean => typeof value === 'string' && value.length > 0
const isFunction = (value: unknown): boolean => typeof value === 'function'

const CHECKS: Record<(typeof CONFIG_KEYS)[number], Check> = {
  agent: {
    expected: 'an object with a string `id` and a function `debug`',
    ok: (v) => isObject(v) && typeof v['id'] === 'string' && typeof v['debug'] === 'function',
  },
  agentId: { expected: 'a non-empty string', ok: nonEmptyString },
  schema: { expected: 'a plain object', ok: isPlainObject },
  sessionStore: { expected: 'an object with functions `load` and `save`', ok: (v) => hasFunctions(v, 'load', 'save') },
  traceStore: { expected: 'an object with functions `append` and `load`', ok: (v) => hasFunctions(v, 'append', 'load') },
  resources: { expected: 'a function', ok: isFunction },
  version: { expected: 'a non-empty string', ok: nonEmptyString },
  close: { expected: 'a function', ok: isFunction },
}

/**
 * Checks the shape of every field present (an `undefined` value counts as absent). Duck-typed:
 * the user's copies of core and the recorder may not be the ones the CLI would import.
 */
export function validateConfig(raw: unknown, file: string): HarnessCliConfig {
  if (!isObject(raw)) {
    throw new ConfigError(`${file}: the config must be an object; received: ${kindOf(raw)}`)
  }
  const known: ReadonlySet<string> = new Set(CONFIG_KEYS)
  for (const key of Object.keys(raw)) {
    if (!known.has(key)) {
      throw new ConfigError(`${file}: unknown config key "${key}"; allowed keys: ${CONFIG_KEYS.join(', ')}`)
    }
  }
  for (const key of CONFIG_KEYS) {
    const value = raw[key]
    if (value === undefined) continue
    const check = CHECKS[key]
    if (!check.ok(value)) {
      throw new ConfigError(`${file}: invalid "${key}": expected ${check.expected}; received: ${kindOf(value)}`)
    }
  }
  return raw as HarnessCliConfig
}
