import { createAgent, createHarness, field, runtime, type Agent, type SessionStore } from '@noetaris/harness'
import { InMemorySessionStore } from '@noetaris/harness-store'

/** An agent to debug, and the session store it saves into. */
export interface Built {
  readonly agent: Agent
  readonly store: SessionStore
}

type State = Record<string, unknown>
type Ctx = { interrupt: (prompt: unknown, id?: string) => Promise<unknown>; signal: AbortSignal }
type Run = (state: State, ctx: Ctx) => Promise<State | undefined>

const schema = {
  notes: field<string[]>({ reduce: (a, b) => [...(a ?? []), ...b] }),
}

/** 300 characters, so a value view cuts it. */
export const LONG_TEXT = 'x'.repeat(300)

/** Pushes `event` to the test's tracker (`globalThis.__cliTest`), if there is one. */
function track(event: string): void {
  ;(globalThis as { __cliTest?: string[] }).__cliTest?.push(event)
}

function build(id: string, loop: (l: any) => void, store: SessionStore = new InMemorySessionStore()): Built { // any: the loop builder type is inferred per harness
  const h = createHarness<Record<string, never>>()(schema).store({ session: store }).loop(loop)
  return { agent: createAgent(id, h, {}), store }
}

const step = (run: Run, route?: () => string) => (route === undefined ? { run } : { run, route })

/** plan → search → summarize */
export function linear(store?: SessionStore): Built {
  return build('linear', (l) => {
    l.start()
      .step('plan', step(async () => ({ notes: ['a'], n: 1 })))
      .step('search', step(async () => ({ notes: ['b'], done: true })))
      .step('summarize', step(async () => ({ text: LONG_TEXT }), () => 'done'))
      .on('done').end()
  }, store)
}

/** plan → ask (interrupt i-1) */
export function asking(): Built {
  return build('asking', (l) => {
    l.start()
      .step('plan', step(async () => ({ n: 1 })))
      .step('ask', step(async (_s, ctx) => ({ answer: await ctx.interrupt('approve?', 'i-1') }), () => 'done'))
      .on('done').end()
  })
}

/** plan → merge (throws) */
export function failing(): Built {
  return build('failing', (l) => {
    l.start()
      .step('plan', step(async () => ({ notes: ['a'] })))
      .step('merge', step(async () => { throw new TypeError('x is undefined') }, () => 'done'))
      .on('done').end()
  })
}

/** prep → fan [a: load, b: fetch] → merge */
export function fanned(): Built {
  return build('fanned', (l) => {
    l.start()
      .step('prep', step(async () => ({ n: 1 })))
      .fork('fan')
      .branch('a', (b: any) => b.start().step('load', step(async () => ({ a: 1 }), () => 'done')).on('done').end()) // any: branch builder
      .branch('b', (b: any) => b.start().step('fetch', step(async () => ({ b: 2 }), () => 'done')).on('done').end()) // any: branch builder
      .step('merge', step(async () => ({ m: true }), () => 'done'))
      .on('done').end()
  })
}

/** prep → fan [b: fetch (interrupt i-12), c: pick (interrupt i-13)] → merge */
export function twoAsks(): Built {
  return build('twoAsks', (l) => {
    l.start()
      .step('prep', step(async () => ({ n: 1 })))
      .fork('fan')
      .branch('b', (b: any) => b.start() // any: branch builder
        .step('fetch', step(async (_s, ctx) => ({ fetched: await ctx.interrupt({ question: 'approve?' }, 'i-12') }), () => 'done'))
        .on('done').end())
      .branch('c', (b: any) => b.start() // any: branch builder
        .step('pick', step(async (_s, ctx) => ({ picked: await ctx.interrupt('pick one', 'i-13') }), () => 'done'))
        .on('done').end())
      .step('merge', step(async () => ({ m: true }), () => 'done'))
      .on('done').end()
  })
}

/** plan writes 12 keys */
export function wide(): Built {
  const keys = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${String(i + 1).padStart(2, '0')}`, i + 1]))
  return build('wide', (l) => { l.start().step('plan', step(async () => keys, () => 'done')).on('done').end() })
}

/** plan returns an empty update */
export function quiet(): Built {
  return build('quiet', (l) => { l.start().step('plan', step(async () => ({}), () => 'done')).on('done').end() })
}

/** plan writes a bigint, a cyclic object and a function → after */
export function odd(): Built {
  return build('odd', (l) => {
    l.start()
      .step('plan', step(async () => {
        const loop: Record<string, unknown> = { name: 'loop' }
        loop['self'] = loop
        return { big: 12n, loop, fn: () => 1 }
      }))
      .step('after', step(async () => ({}), () => 'done'))
      .on('done').end()
  })
}

/** plan reads the runtime slot `model` */
export function withSlot(): Built {
  const store = new InMemorySessionStore()
  const h = createHarness<{ model: string }>()(schema)
    .provide('model', runtime())
    .store({ session: store })
    .loop((l: any) => { // any: the loop builder type is inferred per harness
      l.start().step('plan', step(async (_s, ctx) => ({ model: (ctx as unknown as { model: string }).model }), () => 'done')).on('done').end()
    })
  return { agent: createAgent('withSlot', h, {}), store }
}

/**
 * plan waits until released, or until the run is stopped. In-process it pushes `plan-started` to the
 * tracker and is released through `globalThis.__cliRelease`; with `spawned` it writes `plan-started`
 * to stderr and gives up after 5 s.
 */
export function slow(spawned = false): Built {
  return build('slow', (l) => {
    l.start().step('plan', step(async (_s, ctx) => {
      if (spawned) process.stderr.write('plan-started\n')
      else track('plan-started')
      await new Promise<void>((resolve) => {
        ;(globalThis as { __cliRelease?: () => void }).__cliRelease = resolve
        ctx.signal.addEventListener('abort', () => resolve())
        if (spawned) setTimeout(resolve, 5000).unref()
      })
      return { slow: true }
    }, () => 'done')).on('done').end()
  })
}

/** prep → fan [a: load, b: inner [x: one, y: two] → after] → merge */
export function nested(): Built {
  return build('nested', (l) => {
    l.start()
      .step('prep', step(async () => ({ n: 1 })))
      .fork('fan')
      .branch('a', (b: any) => b.start().step('load', step(async () => ({ a: 1 }), () => 'done')).on('done').end()) // any: branch builder
      .branch('b', (bb: any) => bb.start() // any: branch builder
        .fork('inner')
        .branch('x', (b: any) => b.start().step('one', step(async () => ({ x: 1 }), () => 'done')).on('done').end()) // any: branch builder
        .branch('y', (b: any) => b.start().step('two', step(async () => ({ y: 2 }), () => 'done')).on('done').end()) // any: branch builder
        .step('after', step(async () => ({ bb: true }), () => 'done'))
        .on('done').end())
      .step('merge', step(async () => ({ m: true }), () => 'done'))
      .on('done').end()
  })
}

/** plan throws an Error without a stack */
export function stackless(): Built {
  return build('stackless', (l) => {
    l.start().step('plan', step(async () => {
      const error = new Error('no trace')
      delete error.stack
      throw error
    }, () => 'done')).on('done').end()
  })
}

/** plan → fan [a: load, b: fetch] → ask (interrupt i-1) → merge (throws) */
export function tour(): Built {
  return build('tour', (l) => {
    l.start()
      .step('plan', step(async () => ({ n: 1 })))
      .fork('fan')
      .branch('a', (b: any) => b.start().step('load', step(async () => ({ a: 1 }), () => 'done')).on('done').end()) // any: branch builder
      .branch('b', (b: any) => b.start().step('fetch', step(async () => ({ b: 2 }), () => 'done')).on('done').end()) // any: branch builder
      .step('ask', step(async (_s, ctx) => ({ answer: await ctx.interrupt('approve?', 'i-1') })))
      .step('merge', step(async () => { throw new TypeError('x is undefined') }, () => 'done'))
      .on('done').end()
  })
}
