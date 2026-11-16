import { pathToFileURL } from 'node:url'
import { ConfigError } from '../errors.js'
import { isObject, kindOf, messageOf } from '../kinds.js'
import type { FoundConfig } from './find.js'

export interface LoadedConfig {
  /** What the default export gave: the object itself, or what the factory returned. Not validated yet. */
  readonly raw: unknown
  readonly form: 'object' | 'factory'
}

let tsLoaderRegistered = false

/** Imports the config file and resolves its default export, calling it when it is a factory. */
export async function loadConfig(found: FoundConfig): Promise<LoadedConfig> {
  let module: Record<string, unknown>
  try {
    if (found.kind === 'ts' && !tsLoaderRegistered) {
      const { register } = await import('tsx/esm/api')
      register()
      tsLoaderRegistered = true
    }
    module = (await import(pathToFileURL(found.path).href)) as Record<string, unknown>
  } catch (error) {
    throw new Error(`failed to load ${found.path}: ${messageOf(error)}`, { cause: error })
  }

  const exported = module['default']
  if (typeof exported === 'function') {
    try {
      return { raw: await (exported as () => unknown)(), form: 'factory' }
    } catch (error) {
      throw new Error(`${found.path}: config factory failed: ${messageOf(error)}`, { cause: error })
    }
  }
  if (isObject(exported)) return { raw: exported, form: 'object' }
  throw new ConfigError(
    `${found.path}: the default export must be a config object or a function returning one; received: ${kindOf(exported)}`,
  )
}
