import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { main } from './main.js'
import { cliRoot, fakeIo, fixture } from './test-support.js'

describe('command line', () => {
  it.each([
    ['an unknown command', ['frobnicate'], 'frobnicate'],
    ['a command not available yet', ['playback'], 'playback'],
    ['an unknown flag', ['inspect', '--nope'], '--nope'],
  ])('exits 2 with usage on %s', async (_label, argv, named) => {
    // arrange
    const io = fakeIo(fixture('full'))

    // act
    const code = await main(argv, io)

    // assert
    expect(code).toBe(2)
    expect(io.err()).toContain(named)
    expect(io.err()).toContain('Usage')
  })

  it('prints usage on stdout and exits 0 for --help', async () => {
    // arrange
    const io = fakeIo(fixture('full'))

    // act
    const code = await main(['--help'], io)

    // assert
    expect(code).toBe(0)
    expect(io.out()).toContain('Usage')
    expect(io.out()).toContain('inspect')
  })

  it('prints the package version for --version', async () => {
    // arrange
    const io = fakeIo(fixture('full'))
    const { version } = JSON.parse(readFileSync(join(cliRoot, 'package.json'), 'utf8')) as { version: string }

    // act
    const code = await main(['--version'], io)

    // assert
    expect(code).toBe(0)
    expect(io.out().trim()).toBe(version)
  })
})

describe('command line — positionals', () => {
  it.each([
    ['no command', [], 'missing command'],
    ['an extra argument', ['inspect', 'harness.config.mjs', 'b'], '"b"'],
  ])('exits 2 with usage on %s', async (_label, argv, named) => {
    // arrange
    const io = fakeIo(fixture('full'))

    // act
    const code = await main(argv, io)

    // assert
    expect(code).toBe(2)
    expect(io.err()).toContain(named)
    expect(io.err()).toContain('Usage')
  })
})
