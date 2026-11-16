// Checked by `tsc --noEmit` (pnpm typecheck); not run by vitest.
import { defineConfig } from './index.js'

// @ts-expect-error version must be a string
defineConfig({ version: 1 })

// @ts-expect-error unknown key next to a valid one
defineConfig({ agentId: 'a', sessionstore: {} })

// @ts-expect-error a factory must return a config, not a number
defineConfig(() => 42)

defineConfig(async () => ({ agentId: 'a' }))

// An env var may be undefined; that must type-check under exactOptionalPropertyTypes.
defineConfig({ version: process.env['GIT_SHA'] })
