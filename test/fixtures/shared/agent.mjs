import { createHarness, createAgent, field } from '@noetaris/harness'
import { InMemorySessionStore } from '@noetaris/harness-store'

export const schema = {
  notes: field({ default: () => [], reduce: (a, b) => [...a, ...b] }),
  done: field(),
}

export const sessionStore = new InMemorySessionStore()

const h = createHarness()(schema)
  .store({ session: sessionStore })
  .loop((l) => {
    l.start()
      .step('collect', { run: async () => ({ notes: ['a'] }) })
      .step('finish', { run: async () => ({ done: true }), route: () => 'ok' })
      .on('ok').end()
  })

export const agent = createAgent('notes', h, {})
