import { createAgent, createHarness, field, type FieldDefinition, type SessionStore } from '@noetaris/harness'
import { createRecorder, InMemoryTraceStore, type Level, type TraceRecord, type TraceStore } from '@noetaris/harness-recorder'
import { InMemorySessionStore } from '@noetaris/harness-store'

/** The agent id and session id every recorded session uses. */
export const AGENT_ID = 'notes'
export const SESSION_ID = 's-42'
/** The version the recorder writes on every run. */
export const RECORDED_VERSION = 'abc123'

/** A recorded session: what a config hands to `harness playback`. */
export interface RecordedSession {
  readonly sessionStore: SessionStore
  readonly traceStore: TraceStore
  readonly schema: Record<string, FieldDefinition<any>> // any: FieldDefinition<T> is invariant in T
}

/** Stores to record into; in-memory ones by default. */
export interface Stores {
  readonly sessionStore?: SessionStore
  readonly traceStore?: TraceStore
}

type State = Record<string, unknown>
type Ctx = { interrupt: (prompt: unknown, id?: string) => Promise<unknown> }
type Run = (state: State, ctx: Ctx) => Promise<State>

export const schema = {
  notes: field<string[]>({ reduce: (a, b) => [...(a ?? []), ...b] }),
}

/** 300 characters, so a value view cuts it. */
export const LONG_TEXT = 'x'.repeat(300)

function harness(store: SessionStore) {
  return createHarness<Record<string, never>>()(schema).store({ session: store })
}

/** plan → search → summarize */
function linearHarness(store: SessionStore) {
  return harness(store).loop((l: any) => { // any: the loop builder type is inferred per harness
    l.start()
      .step('plan', { run: (async () => ({ notes: ['a'], n: 1 })) satisfies Run })
      .step('search', { run: (async () => ({ notes: ['b'], done: true })) satisfies Run })
      .step('summarize', { run: (async () => ({ text: LONG_TEXT })) satisfies Run, route: () => 'done' })
      .on('done').end()
  })
}

/** prep → fan [a: load, b: fetch (interrupts as i-12)] → merge */
function forkedHarness(store: SessionStore) {
  return harness(store).loop((l: any) => { // any: the loop builder type is inferred per harness
    l.start()
      .step('prep', { run: (async () => ({ notes: ['prep'] })) satisfies Run })
      .fork('fan')
      .branch('a', (b: any) => b.start() // any: branch builder
        .step('load', { run: (async () => ({ a: 1 })) satisfies Run, route: () => 'done' })
        .on('done').end())
      .branch('b', (b: any) => b.start() // any: branch builder
        .step('fetch', { run: (async (_s, ctx) => ({ b: await ctx.interrupt({ question: 'approve?' }, 'i-12') })) satisfies Run, route: () => 'done' })
        .on('done').end())
      .step('merge', { run: (async () => ({ notes: ['merged'] })) satisfies Run, route: () => 'done' })
      .on('done').end()
  })
}

/** plan → merge (throws) */
function failingHarness(store: SessionStore) {
  return harness(store).loop((l: any) => { // any: the loop builder type is inferred per harness
    l.start()
      .step('plan', { run: (async () => ({ notes: ['a'] })) satisfies Run })
      .step('merge', { run: (async () => { throw new TypeError('x is undefined') }) satisfies Run, route: () => 'done' })
      .on('done').end()
  })
}

interface Rig {
  readonly sessionStore: SessionStore
  readonly traceStore: TraceStore
  readonly agent: ReturnType<typeof createAgent>
  flush(): Promise<void>
}

function rig(build: (store: SessionStore) => any, stores: Stores, level: Level | undefined): Rig { // any: the harness type differs per builder
  const sessionStore = stores.sessionStore ?? new InMemorySessionStore()
  const traceStore = stores.traceStore ?? new InMemoryTraceStore()
  if (level === undefined) {
    return { sessionStore, traceStore, agent: createAgent(AGENT_ID, build(sessionStore), {}), flush: async () => {} }
  }
  const rec = createRecorder(traceStore, { level, version: RECORDED_VERSION })
  return { sessionStore, traceStore, agent: createAgent(AGENT_ID, build(sessionStore), {}, { observer: rec }), flush: () => rec.flush() }
}

const done = (r: Rig): RecordedSession => ({ sessionStore: r.sessionStore, traceStore: r.traceStore, schema })

/** `linear` recorded at level `record`. */
export async function linear(stores: Stores = {}, level: Level = 'record'): Promise<RecordedSession> {
  const r = rig(linearHarness, stores, level)
  await r.agent.run({}, { sessionId: SESSION_ID })
  await r.flush()
  return done(r)
}

/** `linear` recorded at level `trace` (path only). */
export function traced(stores: Stores = {}): Promise<RecordedSession> {
  return linear(stores, 'trace')
}

/** The fork session: the first run pauses on b's interrupt, the second answers `{ ok: true }`. */
export async function forked(stores: Stores = {}): Promise<RecordedSession> {
  const r = rig(forkedHarness, stores, 'record')
  const first = r.agent.run({}, { sessionId: SESSION_ID })
  await first
  await first.resume({ ok: true }, 'i-12')
  await r.flush()
  return done(r)
}

/** `failing`: the second step throws. */
export async function failing(stores: Stores = {}): Promise<RecordedSession> {
  const r = rig(failingHarness, stores, 'record')
  await r.agent.run({}, { sessionId: SESSION_ID })
  await r.flush()
  return done(r)
}

/** `linear` under the debugger, with `n` set to 9 before `search`. */
export async function patched(stores: Stores = {}): Promise<RecordedSession> {
  const r = rig(linearHarness, stores, 'record')
  const dbg = r.agent.debug({}, { sessionId: SESSION_ID })
  await dbg.current
  await dbg.next()
  dbg.setState({ n: 9 })
  await dbg.continue()
  await dbg.done
  await r.flush()
  return done(r)
}

/** `linear` with `count` gap records inserted just before `search`'s step record. */
export async function gapped(count: number): Promise<RecordedSession> {
  const source = await linear()
  const records = await source.traceStore.load(AGENT_ID, SESSION_ID)
  const at = records.findIndex((x) => x.kind === 'step' && x.step === 'search')
  const gaps: TraceRecord[] = Array.from({ length: count }, () => ({
    kind: 'gap', agentId: AGENT_ID, sessionId: SESSION_ID, at: records[at]!.at, dropped: { bufferFull: 1, storeError: 0 },
  }))
  const traceStore = new InMemoryTraceStore()
  await traceStore.append(AGENT_ID, SESSION_ID, [...records.slice(0, at), ...gaps, ...records.slice(at)])
  return { ...source, traceStore }
}

/** `linear` run with no recorder: session-store rows, an empty trace. */
export async function storeOnly(): Promise<RecordedSession> {
  const r = rig(linearHarness, {}, undefined)
  await r.agent.run({}, { sessionId: SESSION_ID })
  return done(r)
}

/** `linear`'s trace with an empty session store. */
export async function traceOnly(): Promise<RecordedSession> {
  const source = await linear()
  return { ...source, sessionStore: new InMemorySessionStore() }
}

/** Nothing recorded. */
export async function empty(): Promise<RecordedSession> {
  return { sessionStore: new InMemorySessionStore(), traceStore: new InMemoryTraceStore(), schema }
}
