import { describe, it, expect } from 'vitest'
import * as agents from './debug-agents.js'
import { debug, norm, runIds } from './debug-test-support.js'

const AT_ASK = [
  'stopped: interrupt  ·  top level  ·  run <id>',
  'last  ask          interrupt  Nms  next: {"kind":"pause"}',
  'interrupt  i-1  prompt: "approve?"',
]

describe('debug: interrupts', () => {
  it('shows the interrupt the run waits on, and lists it', async () => {
    // act
    const { out } = await debug(agents.asking().agent, { lines: ['c', 'interrupts'] })

    // assert
    expect(norm(out)).toBe([
      'session s-1  agent asking',
      'stopped: start  ·  top level  ·  run <id>',
      'next  plan',
      ...AT_ASK,
      '  i-1  top level  prompt: "approve?"',
      '',
    ].join('\n'))
  })

  it('answers with the JSON after the command, spaces included, in a new run', async () => {
    // act
    const { out, err } = await debug(agents.asking().agent, { lines: ['c', 'answer {"ok": true}', 'c', 'state after answer'] })

    // assert
    expect(err).toBe('')
    const ids = runIds(out)
    expect(new Set(ids).size).toBe(2)
    expect(norm(out)).toContain(['stopped: resume  ·  top level  ·  run <id>', 'next  ask'].join('\n'))
    expect(out.endsWith('{\n  "ok": true\n}\n')).toBe(true)
  })

  it('answers a named interrupt', async () => {
    // act
    const { out, err } = await debug(agents.asking().agent, { lines: ['c', 'answer i-1 "yes"', 'c', 'state after answer'] })

    // assert
    expect(err).toBe('')
    expect(out.endsWith('\n"yes"\n')).toBe(true)
  })

  it('refuses an empty answer, an answer that is not JSON, and answers or lists away from an interrupt', async () => {
    // act
    const { err } = await debug(agents.asking().agent, { lines: ['interrupts', 'answer 1', 'c', 'answer', 'answer yes'] })

    // assert
    const lines = err.trimEnd().split('\n')
    expect(lines[0]).toBe('error: not at an interrupt')
    expect(lines[1]).toBe('error: answer(): the debug session is not stopped where this command applies')
    expect(lines[2]).toBe('error: answer needs a JSON value')
    expect(lines[3]).toMatch(/^error: not JSON: /)
  })

  it('lists several pending interrupts and answers the one named', async () => {
    // act
    const { out, err } = await debug(agents.twoAsks().agent, {
      lines: ['c', 'interrupts', 'answer i-13 "second"', 'c', 'interrupts', 'answer {"ok":true}', 'c', 'state after fetched', 'state after picked'],
    })

    // assert
    expect(err).toBe('')
    const text = norm(out)
    expect(text).toContain([
      'stopped: interrupt  ·  branch b  ·  run <id>',
      'last  fan          interrupt  Nms  next: {"kind":"pause"}',
      'interrupt  i-12  prompt: {"question":"approve?"}',
      'pending    2 — type "interrupts" or "answer <id> <json>"',
      '  i-12  branch b  prompt: {"question":"approve?"}',
      '  i-13  branch c  prompt: "pick one"',
      'stopped: resume  ·  top level  ·  run <id>',
      'next  fan',
    ].join('\n'))
    expect(text).toContain('interrupt  i-12  prompt: {"question":"approve?"}\n  i-12  branch b  prompt: {"question":"approve?"}\nstopped: resume')
    expect(text).toContain('ended: done  ·  run <id>\n')
    expect(out.endsWith('{\n  "ok": true\n}\n"second"\n')).toBe(true)
  })
})
