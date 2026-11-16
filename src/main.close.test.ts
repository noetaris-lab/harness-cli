import { describe, it, expect } from 'vitest'
import { main } from './main.js'
import { fakeIo, tempDir, tracker, writeFiles } from './test-support.js'

async function run(source: string, events: string[]): Promise<{ code: number; err: string }> {
  const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': source })
  const io = fakeIo(dir, (stream) => { events.push(stream) })
  const code = await main(['inspect'], io)
  return { code, err: io.err() }
}

const CLOSE = `close: () => { globalThis.__cliTest.push('close') }`

describe('close()', () => {
  it('is called once, after the output, when the command succeeds', async () => {
    // arrange
    const events = tracker()

    // act
    const { code } = await run(`export default { agentId: 'a', ${CLOSE} }`, events)

    // assert
    expect(code).toBe(0)
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
    expect(events.at(-1)).toBe('close')
    expect(events).toContain('stdout')
  })

  it('is called when the config fails shape validation', async () => {
    // arrange
    const events = tracker()

    // act
    const { code } = await run(`export default { sessionstore: {}, ${CLOSE} }`, events)

    // assert
    expect(code).toBe(2)
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
  })

  it('is called when resources() throws', async () => {
    // arrange
    const events = tracker()

    // act
    const { code, err } = await run(
      `export default { resources: () => { throw new Error('no key') }, ${CLOSE} }`,
      events,
    )

    // assert
    expect(code).toBe(1)
    expect(err).toContain('no key')
    expect(events.filter((e) => e === 'close')).toHaveLength(1)
  })

  it('turns a successful run into exit 1 when close throws', async () => {
    // arrange
    const events = tracker()

    // act
    const { code, err } = await run(`export default { agentId: 'a', close: () => { throw new Error('pool stuck') } }`, events)

    // assert
    expect(code).toBe(1)
    expect(err).toContain('close() failed')
    expect(err).toContain('pool stuck')
  })

  it('keeps exit 2 from a shape error when close also throws', async () => {
    // arrange
    const events = tracker()

    // act
    const { code, err } = await run(`export default { sessionstore: {}, close: () => { throw new Error('pool stuck') } }`, events)

    // assert
    expect(code).toBe(2)
    expect(err).toContain('sessionstore')
    expect(err).toContain('pool stuck')
  })
})
