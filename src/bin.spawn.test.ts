import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { main } from './main.js'
import { fakeIo, fixture, runBin, tempDir, writeFiles } from './test-support.js'

const NO_TEST_ENV = { V: undefined, A: undefined, FACTORY_LOG: undefined }

describe('the built bin', () => {
  it('searches harness.config.ts, .mts, .js, .mjs in that order', async () => {
    // arrange
    const order = ['ts', 'mts', 'js', 'mjs']
    const dir = await writeFiles(
      await tempDir(),
      Object.fromEntries(order.map((ext) => [`harness.config.${ext}`, `export default { agentId: '${ext}' }`])),
    )

    for (const ext of order) {
      // act
      const { code, stdout, stderr } = await runBin(['inspect', '--json'], { cwd: dir })

      // assert
      expect(code, stderr).toBe(0)
      const json = JSON.parse(stdout) as { config: { path: string }; agentId: string }
      expect(json.config.path).toBe(join(dir, `harness.config.${ext}`))
      expect(json.agentId).toBe(ext)
      await rm(join(dir, `harness.config.${ext}`))
    }
  }, 40_000)

  it('loads a TS config that imports ./agent.js from agent.ts and uses an enum', async () => {
    // act
    const { code, stdout, stderr } = await runBin(['inspect'], { cwd: fixture('ts') })

    // assert
    expect(code, stderr).toBe(0)
    expect(stdout).toContain('agent: ts-agent')
  }, 10_000)

  it('loads a .mts config through the same TypeScript loader', async () => {
    // act
    const { code, stdout, stderr } = await runBin(['inspect', 'harness.config.mts'], { cwd: fixture('mts') })

    // assert
    expect(code, stderr).toBe(0)
    expect(stdout).toContain('agent: mts-agent')
  }, 10_000)

  it('exits 1 and names the file when a TS config has a syntax error', async () => {
    // act
    const { code, stderr } = await runBin(['inspect'], { cwd: fixture('ts-syntax') })

    // assert
    expect(code).toBe(1)
    expect(stderr).toContain('harness.config.ts')
  }, 10_000)

  describe('--env-path', () => {
    async function envFiles(): Promise<string> {
      return writeFiles(await tempDir(), { e1: 'V=one\nA=from-e1\n', e2: 'V=two\n' })
    }

    it('lets a later file override an earlier one', async () => {
      // arrange
      const dir = await envFiles()

      // act
      const { code, stdout, stderr } = await runBin(
        ['inspect', '--json', '--env-path', join(dir, 'e1'), '--env-path', join(dir, 'e2')],
        { cwd: fixture('env'), env: NO_TEST_ENV },
      )

      // assert
      expect(code, stderr).toBe(0)
      expect(JSON.parse(stdout).version).toBe('two')
    }, 10_000)

    it('lets the shell environment override every file, keeping keys only a file sets', async () => {
      // arrange
      const dir = await envFiles()

      // act
      const { code, stdout, stderr } = await runBin(
        ['inspect', '--json', '--env-path', join(dir, 'e1'), '--env-path', join(dir, 'e2')],
        { cwd: fixture('env'), env: { ...NO_TEST_ENV, V: 'shell' } },
      )

      // assert
      expect(code, stderr).toBe(0)
      const json = JSON.parse(stdout) as { version: string; agentId: string }
      expect(json.version).toBe('shell')
      expect(json.agentId).toBe('from-e1')
    }, 10_000)

    it('exits 2 on a missing file without calling the factory', async () => {
      // arrange
      const dir = await tempDir()
      const log = join(dir, 'factory.log')

      // act
      const { code, stderr } = await runBin(
        ['inspect', '--env-path', 'missing.env'],
        { cwd: fixture('env'), env: { ...NO_TEST_ENV, FACTORY_LOG: log } },
      )

      // assert
      expect(code).toBe(2)
      expect(stderr).toContain('missing.env')
      expect(existsSync(log)).toBe(false)
    }, 10_000)
  })

  it('exits instead of hanging when a config with an open handle fails validation', async () => {
    // arrange
    const dir = await writeFiles(await tempDir(), {
      'harness.config.mjs': `export default () => {
        const timer = setInterval(() => {}, 1000)
        return { sessionstore: {}, close: () => clearInterval(timer) }
      }`,
    })

    // act
    const { code } = await runBin(['inspect'], { cwd: dir, timeoutMs: 8000 })

    // assert
    expect(code).toBe(2)
  }, 10_000)

  it('gives the same exit code and output as main() in-process', async () => {
    // arrange
    const io = fakeIo(fixture('full'))

    // act
    const inProcess = await main(['inspect'], io)
    const spawned = await runBin(['inspect'], { cwd: fixture('full') })

    // assert
    expect(spawned.code).toBe(0)
    expect(spawned.stdout).toContain('agent: notes')
    expect(spawned.code).toBe(inProcess)
    expect(spawned.stdout).toBe(io.out())
  }, 10_000)
})
