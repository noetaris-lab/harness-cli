import { relative } from 'node:path'
import type { HarnessCliConfig } from '../define-config.js'
import { loadUserResources } from '../config/resources.js'
import type { Io } from '../io.js'

export interface InspectInput {
  readonly config: HarnessCliConfig
  readonly path: string
  readonly kind: 'ts' | 'js'
  readonly form: 'object' | 'factory'
  /** `--agent`, if given. */
  readonly agentFlag: string | undefined
  readonly json: boolean
}

interface Report {
  readonly config: { readonly path: string; readonly kind: 'ts' | 'js'; readonly form: 'object' | 'factory' }
  readonly agent: { readonly id: string } | null
  readonly agentId: string | null
  readonly schema: { readonly keys: string[]; readonly reduce: string[] } | null
  readonly stores: {
    readonly session: { readonly name: string; readonly loadHistory: boolean } | null
    readonly trace: { readonly name: string } | null
  }
  readonly resources: string[] | null
  readonly version: string | null
  readonly ready: { readonly debug: true | string; readonly playback: true | string }
}

/** Reports what the config provides and which commands it is ready for. Exits 0 even when not ready. */
export async function inspect(input: InspectInput, io: Io): Promise<number> {
  const report = await buildReport(input)
  io.stdout(input.json ? `${JSON.stringify(report)}\n` : formatText(report, io.cwd))
  return 0
}

async function buildReport({ config, path, kind, form, agentFlag }: InspectInput): Promise<Report> {
  const schema = config.schema
  const session = config.sessionStore
  return {
    config: { path, kind, form },
    agent: config.agent ? { id: config.agent.id } : null,
    agentId: config.agentId ?? null,
    schema: schema
      ? {
          keys: Object.keys(schema),
          reduce: Object.keys(schema).filter((key) => typeof schema[key]?.reduce === 'function'),
        }
      : null,
    stores: {
      session: session ? { name: storeName(session), loadHistory: typeof session.loadHistory === 'function' } : null,
      trace: config.traceStore ? { name: storeName(config.traceStore) } : null,
    },
    resources: config.resources ? Object.keys(await loadUserResources(config)) : null,
    version: config.version ?? null,
    ready: {
      debug: config.agent ? true : 'missing agent',
      playback: playbackReadiness(config, agentFlag),
    },
  }
}

/** What playback still needs, or true. The agent id comes from --agent, then agent.id, then agentId. */
export function playbackReadiness(config: HarnessCliConfig, agentFlag: string | undefined): true | string {
  if (!config.sessionStore) return 'missing sessionStore'
  if (typeof config.sessionStore.loadHistory !== 'function') return 'sessionStore has no loadHistory'
  if (!config.traceStore) return 'missing traceStore'
  if ((agentFlag ?? config.agent?.id ?? config.agentId) === undefined) {
    return 'missing agentId (set agent or agentId in the config, or pass --agent)'
  }
  return true
}

/** The store's class name, or `object` for a plain object. */
function storeName(store: object): string {
  const proto: unknown = Object.getPrototypeOf(store)
  const ctor: unknown = proto === null ? undefined : (proto as { constructor?: unknown }).constructor
  if (typeof ctor !== 'function' || ctor === Object || ctor.name === '') return 'object'
  return ctor.name
}

function formatText(report: Report, cwd: string): string {
  const { schema } = report
  const schemaText = schema === null
    ? '-'
    : `${schema.keys.length} ${schema.keys.length === 1 ? 'key' : 'keys'}: `
      + schema.keys.map((key) => (schema.reduce.includes(key) ? `${key}*` : key)).join(', ')
      + (schema.reduce.length > 0 ? ' (* has reduce)' : '')
  const session = report.stores.session
  const lines = [
    `config: ${relative(cwd, report.config.path)} (${report.config.kind}, ${report.config.form})`,
    `agent: ${report.agent?.id ?? '-'}`,
    `agentId: ${report.agentId ?? '-'}`,
    `schema: ${schemaText}`,
    `session: ${session ? `${session.name} (loadHistory: ${session.loadHistory ? 'yes' : 'no'})` : '-'}`,
    `trace: ${report.stores.trace?.name ?? '-'}`,
    `resources: ${report.resources === null ? '-' : report.resources.length === 0 ? '(none)' : report.resources.join(', ')}`,
    `version: ${report.version ?? '-'}`,
    `debug: ${report.ready.debug === true ? 'ready' : report.ready.debug}`,
    `playback: ${report.ready.playback === true ? 'ready' : report.ready.playback}`,
  ]
  return `${lines.join('\n')}\n`
}
