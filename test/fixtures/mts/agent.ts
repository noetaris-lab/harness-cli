import { createHarness, createAgent } from '@noetaris/harness'

enum Route {
  Done = 'done',
}

const h = createHarness()({})
  .loop((l) => {
    l.start()
      .step('only', { run: async () => ({}), route: () => Route.Done })
      .on(Route.Done).end()
  })

export const agent = createAgent('mts-agent', h, {})
