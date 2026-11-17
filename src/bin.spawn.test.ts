import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LocalFileTraceStore } from '@noetaris/harness-recorder'
import { LocalFileSessionStore } from '@noetaris/harness-store'
import { main } from './main.js'
import * as sessions from './playback-sessions.js'
import { agentProject, norm, spawnBin } from './debug-test-support.js'
import { cliRoot, fakeIo, fixture, runBin, tempDir, writeFiles } from './test-support.js'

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

describe('the built bin: playback', () => {
  /** Records the fork session into local-file stores in a temp dir with a config that reads them. */
  async function recordedProject(): Promise<string> {
    const dir = await tempDir()
    await mkdir(join(dir, 'sessions'))
    await sessions.forked({
      sessionStore: new LocalFileSessionStore({ dir: join(dir, 'sessions') }),
      traceStore: new LocalFileTraceStore({ dir: join(dir, 'traces') }),
    })
    return writeFiles(dir, {
      'harness.config.mjs': [
        `import { LocalFileSessionStore } from '@noetaris/harness-store'`,
        `import { LocalFileTraceStore } from '@noetaris/harness-recorder'`,
        `const here = (p) => new URL(p, import.meta.url).pathname`,
        `export default { agentId: 'notes', sessionStore: new LocalFileSessionStore({ dir: here('./sessions') }), traceStore: new LocalFileTraceStore({ dir: here('./traces') }) }`,
      ].join('\n'),
    })
  }

  it('browses a session recorded by another process', async () => {
    // arrange
    const dir = await recordedProject()

    // act
    const { code, stdout, stderr } = await runBin(['playback', '--session', 's-42'], { cwd: dir, input: 'steps\nshow 2\n' })

    // assert
    expect(code, stderr).toBe(0)
    expect(stdout).toMatch(/^ {5}3 {2}fan {17}interrupt .* {3}branches: a done, b paused$/m)
    expect(stdout).toContain('interrupt  i-12  prompt: {"question":"approve?"}  answered: {"ok":true}')
  }, 15_000)

  it('exits 1 when a piped command failed', async () => {
    // arrange
    const dir = await recordedProject()

    // act
    const { code, stderr } = await runBin(['playback', '--session', 's-42'], { cwd: dir, input: 'bogus\n' })

    // assert
    expect(stderr).toContain('error: unknown command "bogus"')
    expect(code).toBe(1)
  }, 15_000)
})

describe('the built bin: debug', () => {
  it('drives a fork, an interrupt and an error from a stdin script', async () => {
    // arrange
    const dir = await agentProject('tour')
    const script = ['break merge', 'n', 'into', 'focus b', 'n', 'frames', 'ca', 'answer {"ok":true}', 'c', 'c', 'show'].join('\n') + '\n'

    // act
    const { code, stdout, stderr } = await runBin(['debug', '--session', 's-1'], { cwd: dir, input: script })

    // assert
    expect(stderr).toBe('')
    expect(code).toBe(0)
    const text = norm(stdout)
    const expected = [
      'stopped: fork-entry  ·  branch a  ·  run <id>',
      'stopped: fork-entry  ·  branch b  ·  run <id>',
      'stopped: branch-end  ·  branch a  ·  run <id>\nframe b ended: done',
      '*   a  held  next: load',
      'stopped: interrupt  ·  top level  ·  run <id>',
      'stopped: resume  ·  top level  ·  run <id>\nnext  ask',
      'stopped: breakpoint  ·  top level  ·  run <id>',
      'next  merge',
      'ended: $error  ·  run <id>',
      'error  TypeError: x is undefined',
      'ended: $error  ·  run <id>',
    ]
    let at = 0
    for (const part of expected) {
      const found = text.indexOf(part, at)
      expect(found, part).toBeGreaterThanOrEqual(at)
      at = found + part.length
    }
  }, 20_000)

  it('stops the run on SIGINT over a pipe and still closes the config', async () => {
    // arrange
    const dir = await tempDir()
    const agentsPath = JSON.stringify(join(cliRoot, 'src', 'debug-agents.js'))
    await writeFiles(dir, {
      'harness.config.ts': [
        `import { writeFileSync } from 'node:fs'`,
        `import { slow } from ${agentsPath}`,
        `export default () => ({ agent: slow(true).agent, close: () => { writeFileSync(new URL('./closed', import.meta.url), 'x') } })`,
      ].join('\n'),
    })
    const child = spawnBin(['debug'], dir)
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString() })
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString()
      if (stderr.includes('plan-started')) child.kill('SIGINT')
    })
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000)

    // act
    child.stdin.write('c\n')
    const code = await new Promise<number | null>((resolve) => child.on('close', (c) => resolve(c)))
    clearTimeout(timer)

    // assert
    expect(code).toBe(0)
    expect(norm(stdout)).toMatch(/\nended: .*  ·  run <id>\n/)
    expect(existsSync(join(dir, 'closed'))).toBe(true)
  }, 20_000)

  it('reads --input-file relative to the working directory', async () => {
    // arrange
    const dir = await agentProject('linear')
    await writeFile(join(dir, 'in.json'), '{"q":"hi"}')

    // act
    const { code, stdout, stderr } = await runBin(['debug', '--input-file', 'in.json'], { cwd: dir, input: 'state\n' })

    // assert
    expect(stderr).toBe('')
    expect(code).toBe(0)
    expect(stdout.endsWith('scope: top level\nq         "hi"\n')).toBe(true)
  }, 15_000)
})
