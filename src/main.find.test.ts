import { describe, it, expect } from 'vitest'
import { main } from './main.js'
import { fakeIo, tempDir, writeFiles } from './test-support.js'

describe('finding the config file', () => {
  it('loads the path given on the command line, even when a default config sits in the same directory', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), {
      'harness.config.mjs': `export default { agentId: 'default' }`,
      'other.mjs': `export default { agentId: 'explicit' }`,
    })
    const io = fakeIo(dir)

    // act
    const code = await main(['inspect', 'other.mjs', '--json'], io)

    // assert
    expect(code).toBe(0)
    expect(JSON.parse(io.out()).agentId).toBe('explicit')
  })

  it('exits 2 and lists every file name it looked for when no path is given and no default exists', async () => {
    // arrange
    const io = fakeIo(await tempDir())

    // act
    const code = await main(['inspect'], io)

    // assert
    expect(code).toBe(2)
    for (const name of ['harness.config.ts', 'harness.config.mts', 'harness.config.js', 'harness.config.mjs']) {
      expect(io.err()).toContain(name)
    }
  })

  it('exits 2 and names the path when the given file does not exist', async () => {
    // arrange
    const io = fakeIo(await tempDir())

    // act
    const code = await main(['inspect', 'nope.mjs'], io)

    // assert
    expect(code).toBe(2)
    expect(io.err()).toContain('nope.mjs')
  })

  it.each(['a.cjs', 'a.json'])('exits 2 and names the allowed extensions for %s', async (file) => {
    // arrange
    const dir = await writeFiles(await tempDir(), { [file]: file.endsWith('.json') ? '{}' : 'module.exports = {}' })
    const io = fakeIo(dir)

    // act
    const code = await main(['inspect', file], io)

    // assert
    expect(code).toBe(2)
    expect(io.err()).toContain(file)
    for (const ext of ['.ts', '.mts', '.js', '.mjs']) expect(io.err()).toContain(ext)
  })
})
