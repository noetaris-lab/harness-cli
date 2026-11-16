import { fileURLToPath } from 'node:url'
import { LocalFileTraceStore } from '@noetaris/harness-recorder'
import { agent, schema, sessionStore } from '../shared/agent.mjs'

export default {
  agent,
  schema,
  sessionStore,
  traceStore: new LocalFileTraceStore({ dir: fileURLToPath(new URL('./.traces', import.meta.url)) }),
  resources: () => ({ model: 'sk-SECRET', observer: {} }),
  version: 'abc123',
  close: () => { globalThis.__cliTest?.push('close') },
}
