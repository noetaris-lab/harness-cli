import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { main } from './main.js'
import { fakeIo, fixture, tempDir, tracker, writeFiles } from './test-support.js'

async function inspectJson(cwd: string, args: string[] = []): Promise<{ code: number; json: Record<string, any>; err: string }> {
  const io = fakeIo(cwd)
  const code = await main(['inspect', ...args, '--json'], io)
  return { code, json: io.out() === '' ? {} : JSON.parse(io.out()), err: io.err() }
}

describe('loading the config module', () => {
  it('loads a .mjs config in object form', async () => {
    // act
    const { code, json } = await inspectJson(fixture('full'))

    // assert
    expect(code).toBe(0)
    expect(json.agent).toEqual({ id: 'notes' })
    expect(json.config).toEqual({ path: join(fixture('full'), 'harness.config.mjs'), kind: 'js', form: 'object' })
  })

  it('loads a .js config whose default export is a sync factory', async () => {
    // act
    const { code, json } = await inspectJson(fixture('js-factory'))

    // assert
    expect(code).toBe(0)
    expect(json.agent).toEqual({ id: 'notes' })
    expect(json.config).toMatchObject({ kind: 'js', form: 'factory' })
  })

  it('calls an async factory exactly once', async () => {
    // arrange
    const events = tracker()
    const dir = await writeFiles(await tempDir(), {
      'harness.config.mjs': `export default async () => { globalThis.__cliTest.push('factory'); return { agentId: 'a' } }`,
    })

    // act
    const { code, json } = await inspectJson(dir)

    // assert
    expect(code).toBe(0)
    expect(json.config.form).toBe('factory')
    expect(events).toEqual(['factory'])
  })

  it('exits 1 with the file and the original message when the module throws while loading', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': `throw new Error('boom at top')` })

    // act
    const { code, err } = await inspectJson(dir)

    // assert
    expect(code).toBe(1)
    expect(err).toContain(`failed to load ${join(dir, 'harness.config.mjs')}`)
    expect(err).toContain('boom at top')
  })

  it('exits 1 when the factory throws', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), {
      'harness.config.mjs': `export default () => { throw new Error('kaput') }`,
    })

    // act
    const { code, err } = await inspectJson(dir)

    // assert
    expect(code).toBe(1)
    expect(err).toContain('config factory failed: kaput')
  })

  it.each([
    ['no default export', `export const x = 1`, 'undefined'],
    ['a number', `export default 42`, 'number'],
  ])('exits 2 when the default export is %s', async (_label, source, received) => {
    // arrange
    const dir = await writeFiles(await tempDir(), { 'harness.config.mjs': source })

    // act
    const { code, err } = await inspectJson(dir)

    // assert
    expect(code).toBe(2)
    expect(err).toContain('default export')
    expect(err).toContain(received)
  })
})
