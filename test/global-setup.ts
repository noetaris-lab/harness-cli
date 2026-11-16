import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Spawn tests run the built bin: build it once before the suite. Temp configs go under .tmp/. */
export default function setup(): () => void {
  execFileSync('pnpm', ['build'], { cwd: root, stdio: 'ignore' })
  return () => rmSync(new URL('../.tmp', import.meta.url), { recursive: true, force: true })
}
