import { writeFileSync } from 'node:fs'

export default () => {
  if (process.env.FACTORY_LOG) writeFileSync(process.env.FACTORY_LOG, 'called')
  return { version: process.env.V, agentId: process.env.A }
}
