import { describe, it, expect } from 'vitest'
import { toJson } from './json.js'

/** What a JSON line would carry for `value`. */
const printed = (value: unknown): unknown => JSON.parse(JSON.stringify(toJson(value)) ?? 'null')

describe('toJson', () => {
  it('turns an Error anywhere into its name, message and stack', () => {
    // arrange
    const error = new RangeError('too far')

    // act
    const out = printed({ a: { b: [error] } }) as { a: { b: [Record<string, unknown>] } }

    // assert
    expect(out.a.b[0]).toEqual({ name: 'RangeError', message: 'too far', stack: error.stack })
  })

  it('leaves stack out for an Error without one', () => {
    // arrange
    const error = new Error('bare')
    delete error.stack

    // act
    const out = printed(error)

    // assert
    expect(out).toEqual({ name: 'Error', message: 'bare' })
  })

  it('honours toJSON, drops symbols, and turns bigints into strings', () => {
    // act
    const out = printed({ when: new Date(0), s: Symbol('x'), big: 5n })

    // assert
    expect(out).toEqual({ when: '1970-01-01T00:00:00.000Z', big: '5' })
  })

  it('marks a cycle, but prints a value reached twice without a cycle in full both times', () => {
    // arrange
    const shared = { v: 1 }
    const cyclic: Record<string, unknown> = { name: 'c' }
    cyclic['self'] = { back: cyclic }

    // act
    const out = printed({ a: shared, b: shared, cyclic })

    // assert
    expect(out).toEqual({ a: { v: 1 }, b: { v: 1 }, cyclic: { name: 'c', self: { back: '[Circular]' } } })
  })
})
