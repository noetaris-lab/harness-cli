# @noetaris/harness-cli

A terminal debugger and playback viewer for [`@noetaris/harness`](https://github.com/noetaris-lab/harness)
agents. You point it at a small config file that exports your agent and its stores; it gives you a
command prompt over a live run or over a recorded session.

- **`harness inspect`** — loads the config and reports what it provides, and which commands it is ready for
- **`harness debug`** — runs the agent step by step: breakpoints, stepping, editing state, fork branches, interrupts
- **`harness playback`** — opens a finished session from its session store and trace store, and moves through its steps

Both `debug` and `playback` read commands from stdin, so you can type them or pipe a script in.

## Installation

```bash
pnpm add -D @noetaris/harness-cli
```

Peer dependencies (both are needed, even if you only use `debug`):

```bash
pnpm add @noetaris/harness            # 0.13.0 or later
pnpm add @noetaris/harness-recorder   # 0.1.1 or later
```

The quick start also uses the local-file session store:

```bash
pnpm add @noetaris/harness-store
```

Node.js 22 or later. TypeScript config files load through [tsx](https://tsx.is), which the CLI
brings with it; there is nothing else to install. Run the CLI with `pnpm exec harness …` (or
`npx harness …`).

## Quick start

An agent with a fork and an interrupt, recorded into local files. `agent.ts`:

```typescript
import { createAgent, createHarness, field } from '@noetaris/harness'
import { LocalFileSessionStore } from '@noetaris/harness-store'
import { createRecorder, LocalFileTraceStore } from '@noetaris/harness-recorder'

export const schema = {
  topic: field<string>({ default: () => '' }),
  log: field<string[]>({ default: () => [], reduce: (a, b) => [...a, ...b] }),
  web: field<string>({ default: () => '' }),
  docs: field<string>({ default: () => '' }),
  draft: field<string>({ default: () => '' }),
  approved: field<boolean>({ default: () => false }),
}

export const sessionStore = new LocalFileSessionStore({ dir: './data/sessions' })
export const traceStore = new LocalFileTraceStore({ dir: './data/traces' })
export const recorder = createRecorder(traceStore, { level: 'record' })

const h = createHarness()(schema)
  .store({ session: sessionStore })
  .loop((l) => {
    l.start()
      .step('plan', { run: async (s) => ({ log: [`plan ${s.topic}`] }) })
      .fork('gather')
      .branch('web', (b) => b.start()
        .step('search', { run: async () => ({ web: '3 articles' }), route: () => 'done' })
        .on('done').end())
      .branch('docs', (b) => b.start()
        .step('read', { run: async () => ({ docs: '2 pages' }), route: () => 'done' })
        .on('done').end())
      .step('write', { run: async (s) => ({ draft: `${s.topic}: ${s.web}, ${s.docs}`, log: ['write'] }) })
      .step('review', {
        run: async (s, ctx) => ({ approved: (await ctx.interrupt({ question: 'publish?', draft: s.draft }, 'publish')) === true }),
        route: (s) => (s.approved ? 'publish' : 'reject'),
      })
      .on('publish').end()
      .on('reject').end()
  })

// The recorder is the agent's observer, so every run is recorded, debug runs too.
export const agent = createAgent('brief', h, {}, { observer: recorder })
```

`harness.config.ts`, next to it:

```typescript
import { defineConfig } from '@noetaris/harness-cli'
import { agent, recorder, schema, sessionStore, traceStore } from './agent.js'

export default defineConfig({
  agent,
  schema,
  sessionStore,
  traceStore,
  close: () => recorder.flush(),   // write the last records before the CLI exits
})
```

Check the config:

```console
$ pnpm exec harness inspect
config: harness.config.ts (ts, object)
agent: brief
agentId: -
schema: 6 keys: topic, log*, web, docs, draft, approved (* has reduce)
session: LocalFileSessionStore (loadHistory: yes)
trace: LocalFileTraceStore
resources: -
version: -
debug: ready
playback: ready
```

Debug a run. Here the commands come from a pipe: stop before `write`, look at the state, change
`topic`, go on, approve the interrupt, and run to the end.

```console
$ printf '%s\n' 'break write' 'c' 'state' 'set topic "harness CLI"' 'c' 'answer true' 'c' \
    | pnpm exec harness debug --session s1 --input '{"topic":"CLI"}'
session s1  agent brief
stopped: start  ·  top level  ·  run 9e71b630-0fc8-4a4e-9058-0f21224ced5f
next  plan
  write
stopped: breakpoint  ·  top level  ·  run 9e71b630-0fc8-4a4e-9058-0f21224ced5f
last  gather       ok         1ms  next: {"kind":"step","name":"write"}
  ~ web     "" → "3 articles"
  ~ docs    "" → "2 pages"
next  write
scope: top level
topic     "CLI"
log       ["plan CLI"]
web       "3 articles"
docs      "2 pages"
draft     ""
approved  false
~ topic   "CLI" → "harness CLI"
stopped: interrupt  ·  top level  ·  run 9e71b630-0fc8-4a4e-9058-0f21224ced5f
last  review       interrupt  0ms  next: {"kind":"pause"}
interrupt  publish  prompt: {"question":"publish?","draft":"harness CLI: 3 articles, 2 pages"}
stopped: resume  ·  top level  ·  run e48aa7ea-6cd8-4f21-a3d6-6896bef6d310
next  review
ended: publish  ·  run e48aa7ea-6cd8-4f21-a3d6-6896bef6d310
last  review       ok         0ms  next: {"kind":"end"}  signal: publish
  ~ approved false → true
```

Play the same session back. Nothing runs again; the state is rebuilt from the records.

```console
$ printf '%s\n' 'steps' | pnpm exec harness playback --session s1
session s1  agent brief  ·  2 runs, 7 steps
run 0  9e71b630-0fc8-4a4e-9058-0f21224ced5f  record  end: $interrupt
>    0  plan                ok            1ms
     1    web/search        ok            0ms
     2    docs/read         ok            1ms
     3  gather              ok            1ms   branches: web done, docs done
 ~   4  write               ok            1ms
     5  review              interrupt     0ms   answered
run 1  e48aa7ea-6cd8-4f21-a3d6-6896bef6d310  record  resumed from 9e71b630-0fc8-4a4e-9058-0f21224ced5f  end: publish
     6  review              ok            0ms   retry of #5
```

The `~` on step 4 marks the `set topic` you made before it ran. More in
[`harness playback`](#harness-playback).

## The config file

### Finding it

`harness <command> [config]` takes the path of a config file. Without one, it looks in the current
directory for `harness.config.ts`, `harness.config.mts`, `harness.config.js` and
`harness.config.mjs`, in that order. Other extensions are refused.

TypeScript files are loaded with tsx: they are transpiled, **not type-checked**. Run `tsc` yourself
if you want type errors reported. Relative paths inside the config (a store's `dir`, say) are
relative to the current directory, as in any Node.js program.

### What it exports

The default export is a config object, or a function (sync or async) that returns one. Wrap it in
`defineConfig()` for types; it returns its argument unchanged. A function runs once per command,
so it can read environment variables, open pools or connect clients.

| Field | Type | Used by |
|---|---|---|
| `agent` | the `Agent` from `createAgent()` | `debug`; `playback` takes its `agent.id` when there is no `--agent` |
| `agentId` | string | `playback`, when there is no `agent` |
| `schema` | the schema object given to `createHarness` | `playback`, to merge updates with their reducers |
| `sessionStore` | a `SessionStore` with `loadHistory` | `playback` |
| `traceStore` | the `TraceStore` the recorder writes to | `playback` |
| `resources` | `() => object` (may be async) | `debug`: the resources of the run (`runtime()` slots, an observer, …) |
| `version` | string | `playback`: compared with each recorded run's version |
| `close` | `() => void` (may be async) | every command: called once at the end |

Every field is optional; each command checks only the ones it needs (`harness inspect` tells you
which are missing). The config is checked when it loads: an unknown key, or a field of the wrong
shape, is an error that names the file, the field, what was expected and what was received.

```console
$ pnpm exec harness inspect typo/harness.config.ts
error: /…/typo/harness.config.ts: unknown config key "agnet"; allowed keys: agent, agentId, schema, sessionStore, traceStore, resources, version, close
```

### Resources

`resources()` is called once per command. The CLI adds two keys of its own to what it returns:

- `sessionId` — from `--session`, or a new id. If `resources()` returns a `sessionId`, the CLI's wins.
- `signal` — an `AbortSignal` that Ctrl+C aborts. `resources()` must not return a `signal`: that
  would take Ctrl+C away from you, so the CLI stops with an error.

### Closing

`close()` runs once when the command ends, whatever happened — after an error too — as long as the
config loaded (for a function, once it returned). Flush a recorder, end a pool, close a client
here. If `close()` throws, the error is printed and a successful command exits 1.

### Secrets and env files

The CLI never loads `.env` by itself. Pass `--env-path <file>` to load one before the config is
read; repeat it for several files. A later file overrides an earlier one, and a variable already
set in the shell overrides every file. The flag isn't called `--env-file` because Node.js reads
that name itself.

A config that reads its settings from the environment:

```typescript
import { defineConfig } from '@noetaris/harness-cli'
import { LocalFileSessionStore } from '@noetaris/harness-store'
import { LocalFileTraceStore } from '@noetaris/harness-recorder'
import { schema } from '../agent.js'

export default defineConfig(async () => {
  const dir = process.env.BRIEF_DATA_DIR
  if (dir === undefined) throw new Error('set BRIEF_DATA_DIR')
  return {
    agentId: 'brief',
    schema,
    sessionStore: new LocalFileSessionStore({ dir: `${dir}/sessions` }),
    traceStore: new LocalFileTraceStore({ dir: `${dir}/traces` }),
  }
})
```

```console
$ pnpm exec harness inspect factory/harness.config.ts
error: /…/factory/harness.config.ts: config factory failed: set BRIEF_DATA_DIR
$ pnpm exec harness inspect factory/harness.config.ts --env-path .env
config: factory/harness.config.ts (ts, factory)
agent: -
agentId: brief
schema: 6 keys: topic, log*, web, docs, draft, approved (* has reduce)
session: LocalFileSessionStore (loadHistory: yes)
trace: LocalFileTraceStore
resources: -
version: -
debug: missing agent
playback: ready
```

## `harness inspect`

```
harness inspect [config] [--agent <id>] [--json] [--env-path <path>]
```

Loads the config, calls `resources()` if there is one, and prints one `key: value` line per field
(`-` when absent; `*` marks schema keys with a reducer). The last two lines say whether `debug`
and `playback` are ready, or what they still need. Use it first when a command complains about
the config.

It exits 0 when the config loads, even when a command isn't ready. A `resources()` or `close()`
that fails gives the usual exit codes ([Exit codes](#exit-codes)).

`--json` prints one object, with `null` for what is absent:

```json
{"config":{"path":"/…/harness.config.ts","kind":"ts","form":"object"},"agent":{"id":"brief"},"agentId":null,"schema":{"keys":["topic","log","web","docs","draft","approved"],"reduce":["log"]},"stores":{"session":{"name":"LocalFileSessionStore","loadHistory":true},"trace":{"name":"LocalFileTraceStore"}},"resources":null,"version":null,"ready":{"debug":true,"playback":true}}
```

## `harness debug`

```
harness debug [config] [--session <id>] [--input <json> | --input-file <path>] [--json] [--env-path <path>]
```

Runs the config's `agent` under [`agent.debug()`](https://github.com/noetaris-lab/harness#debugging-a-run),
held before its first step, and reads commands. The agent runs **inside the CLI's process**.

- `--input` / `--input-file` give the initial state, as a JSON object (default `{}`). Use one or
  the other.
- `--session` picks the session id; without it the CLI makes a new one. With the id of a session
  that already exists, the debug run is a new turn on it, as `agent.run()` would be.
- The CLI does not record anything itself. To play a debug run back later, record the agent (a
  recorder as its observer, as in the quick start, or in `resources()`).

### The stop banner

After every command that moves the run, the CLI prints where it stopped:

```
stopped: breakpoint  ·  top level  ·  run 9e71b630-0fc8-4a4e-9058-0f21224ced5f
last  gather       ok         1ms  next: {"kind":"step","name":"write"}
  ~ web     "" → "3 articles"
  ~ docs    "" → "2 pages"
next  write
```

- The title: why it stopped (`start`, `step`, `breakpoint`, `resume`, `fork-entry`, `branch-end`,
  `interrupt`), in which frame (`top level` or `branch <path>`), and the run id. At the end:
  `ended: <signal>`.
- `last`: the step that just settled, its outcome, duration, where it routes next, and its signal.
- What that step changed: `~` changed, `+` added, `-` removed, at most 10 lines (then
  `… N more, type "state diff"`). Values are cut at 120 characters.
- Extra lines when they apply: `condition threw: …`, `frame <path> ended: …`,
  `frames: …` (at a fork entry), `interrupt <id> prompt: …`, `error <name>: <message>`.
- `next`: the step that runs next.

### Commands

| Command | Alias | What it does |
|---|---|---|
| `next` | `n` | run one step of the focused frame (a whole fork counts as one step) |
| `into` | `i` | enter the fork ahead, holding every branch at its first step |
| `continue` | `c` | run the focused frame to a breakpoint or its end |
| `continue all` | `ca` | release every held frame |
| `stop` | | end the session |
| `break <step> [when <expr>]` | | stop before a step, when the expression over state is true |
| `clear <step>` | | remove the breakpoint on a step |
| `breaks` | | list the breakpoints |
| `show [--stack]` | | show the stop and the last step: its update, error (with its stack) and fork branches |
| `state [before\|after\|diff] [key]` | | show the state after (default) or before the last step, or what it changed; with a key, its full value |
| `update [key]` | | print the last step's update in full |
| `set <key> <json>` | | set a state key of the focused frame |
| `frames` | | list the frames |
| `focus <path>` | | focus a held frame (`web`, `a/b`, or `top`) |
| `interrupts` | | list the interrupts the run waits on |
| `answer [<id>] <json>` | | answer an interrupt (default: the first one) |
| `help` | | list the commands |
| `quit` | | stop the session and leave |

A command that fails prints `error: …` and the prompt comes back; nothing changed. When the debug
API refuses a command (stepping after the end, `set` at an interrupt, …) its message is printed as
it is.

### Breakpoints

`break review` stops before every run of `review`. `break review when state.draft.length > 100`
stops only when the condition is true. The condition is a JavaScript expression with one
variable, `state`. It is compiled when you type it, so a syntax error is reported at once and no
breakpoint is set. If it throws while the run checks it, the run stops there and the banner says
`condition threw: …`.

The expression runs in the CLI's process, like your own code. It must not change `state`.

### Looking at and changing state

`state` shows the state of the focused frame after the last step; `state before` and `state diff`
compare it with the state before that step; `state after draft` prints one value in full,
indented. `update` prints what the last step returned.

`set <key> <json>` writes one key, as JSON (`set topic "harness CLI"`, `set approved true`). It
overwrites the value (no reducer), only while the run is held at a step stop, and it can't touch
`$` keys. It prints the change:

```
~ topic   "CLI" → "harness CLI"
```

### Forks

`next` runs a whole fork as one step. `into` enters it instead: every branch is held at its first
step and the first branch gets the focus. `next` and `continue` then drive only the focused
branch; when it ends, the focus moves to the next held one. `continue all` (`ca`) releases every
branch and prints the first stop any of them makes.

```console
$ printf '%s\n' 'n' 'into' 'frames' 'n' 'frames' 'ca' | pnpm exec harness debug --session s2 --input '{"topic":"forks"}'
…
stopped: fork-entry  ·  branch web  ·  run e2c1520f-ddfd-4730-9135-8e0255aae5fd
frames: web held, docs held
next  search
  top level  in-fork
*   web  held  next: search
    docs  held  next: read
stopped: branch-end  ·  branch docs  ·  run e2c1520f-ddfd-4730-9135-8e0255aae5fd
frame web ended: done
next  read
  top level  in-fork
    web  ended
*   docs  held  next: read
stopped: interrupt  ·  top level  ·  run e2c1520f-ddfd-4730-9135-8e0255aae5fd
…
```

`*` marks the focused frame. `focus docs` (or `focus a/b` for a nested branch, `focus top` for the
top level) moves the focus to another held frame.

### Interrupts

When a step calls `ctx.interrupt()`, the run stops with an `interrupt` banner. `interrupts` lists
every interrupt the run waits on (a fork can wait on several):

```
  publish  top level  prompt: {"question":"publish?","draft":"forks: 3 articles, 2 pages"}
```

`answer <json>` answers the first one; `answer <id> <json>` answers a given one. The first word is
taken as an id only when it matches a pending interrupt id. The value must be strict JSON:
`answer "yes"`, not `answer yes`. The run resumes and stops again before the step that waited, so
you can watch it run again.

### Ending

The prompt stays open after the run ends, so you can still use `show`, `state`, `update` and
`frames`. `quit`, or the end of the input, stops the session if it still runs and leaves.

| Ctrl+C | The CLI |
|---|---|
| on a terminal, while a command runs | stops the run; the command prints the end banner; the prompt stays |
| on a terminal, at the prompt | stops the session and leaves, like `quit` |
| with commands piped in | stops the run and leaves |

A run that ends with an error is not a failure of the CLI: the banner shows the error, and the exit
code is not changed. If the debug session itself fails (the session, not a step of your agent),
the CLI prints `debug session failed: …` at the next command, ends the REPL and exits 1.

## `harness playback`

```
harness playback [config] --session <id> [--agent <id>] [--json] [--env-path <path>]
```

Opens a recorded session with
[`loadPlayback()`](https://github.com/noetaris-lab/harness-recorder#playback) and reads commands.
Nothing runs again. It needs, from the config:

- `sessionStore`, one that implements `loadHistory` (the in-memory, local-file and Postgres stores
  do; Redis doesn't);
- `traceStore`, reading where the recorder wrote;
- an agent id: `--agent`, else `agent.id`, else `agentId`;
- `schema`, so keys with a reducer are merged as in the run (without it every update overwrites);
- `version` (optional), to warn about runs recorded by another version.

The stores are new objects in the CLI's process: they must read storage that outlives the agent's
process (files, a database). An in-memory store is empty here.

### Opening

The CLI prints a summary: the session, the agent, the number of runs and steps, then up to 10
warnings (`warnings` lists them all). With no record at all for the session, it stops:

```console
$ pnpm exec harness playback --session nope
error: no records for session nope of agent brief (an in-memory trace store can't be read from another process)
```

A session with session-store rows but no trace records opens with a note: only its runs are
known, not its steps.

### Commands

| Command | What it does |
|---|---|
| `runs` | list the runs of the session |
| `steps [run <n>]` | list the steps, or the steps of one run |
| `show [i] [--stack]` | show a step (default: the current one) and move there |
| `next` / `prev` | move to the next / previous step |
| `goto <i\|name>` | move to step `i`, or to the next step with that name |
| `state [before\|after\|diff] [i] [key]` | show the state after (default) or before a step, or what it changed; with a key, its full value |
| `update [i]` | print a step's update in full |
| `warnings [i]` | list the warnings, or those of step `i` |
| `help` | list the commands |
| `quit` | end the session |

There is a cursor, the current step; it starts at step 0. A command given an index works on that
step and moves the cursor there. `goto <name>` searches forward from the cursor: type it again to
find the next one.

```console
$ printf '%s\n' 'show 4' 'state diff' 'goto review' 'goto review' 'state after approved' \
    | pnpm exec harness playback --session s1
session s1  agent brief  ·  2 runs, 7 steps
#4  write  (run 0)
outcome    ok   1ms   next: {"kind":"step","name":"review"}
patches    before this step: topic
update     {"draft":"harness CLI: 3 articles, 2 pages","log":["write"]}
scope: top level
~ log     ["plan CLI"] → ["plan CLI","write"]
~ draft   "" → "harness CLI: 3 articles, 2 pages"
>    5  review              interrupt     0ms   answered
>    6  review              ok            0ms   retry of #5
true
```

### Reading the step list

- Steps are grouped by run. A run header shows its id, its record level, the run it resumed, how
  it ended, and its warnings.
- Branch steps are indented, with their branch path (`web/search`); the fork step comes after its
  branches, when it settles.
- A step that called `ctx.interrupt()` shows twice: the attempt that paused (`answered`) and the
  run after the answer (`retry of #5`).
- Marks in the first column: `>` the cursor, `~` a debug `set` was made before this step, `!`
  records were lost before this step.

### When the state is unknown

The state can't always be rebuilt: the CLI then prints why, in a sentence, instead of values. Once
unknown, it stays unknown to the end of that run.

| Reason | Means |
|---|---|
| `trace-level` | the run was recorded at level `trace` (path only, no updates) |
| `no-initial-state` | the session store has no row for this run, so its starting state is unknown |
| `update-error` | a step on the way had an update that could not be recorded |
| `patch-error` | a debug patch on the way was not recorded, or does not match its step |
| `gap` | records were lost before this step |
| `no-branch-state` | the run resumes a fork whose branch states are unknown |
| `missing-fork-record` | branch steps were recorded without the fork step that merges them |
| `missing-reducer` | a key written by several fork branches has no reducer in the config's `schema` |
| `reducer-error` | a reducer threw while rebuilding the state |

Steps of a `trace`-level run still show their path, outcome and duration; `update` says the update
was not recorded. See the recorder's docs for the
[details](https://github.com/noetaris-lab/harness-recorder#when-state-is-unknown).

## Scripting

Both REPLs read one command per line from stdin. On a terminal they show a `> ` prompt; on a pipe
they don't, and each command just prints its result. Commands run one at a time, in order.

With `--json`, every command prints exactly one JSON object on one line, errors included, and
every object has a `type`. The data are the debug and playback API objects as they are, uncut.

```console
$ printf '%s\n' 'goto review' 'bogus' 'state after 6 approved' | pnpm exec harness playback --session s1 --json
{"type":"session","sessionId":"s1","agentId":"brief","runs":2,"steps":7,"traced":true,"warnings":[]}
{"type":"step","cursor":5,"step":{"at":1794882803937,"seq":6,"step":"review","outcome":"interrupt","durationMs":0,"next":{"kind":"pause"},"interrupt":{"interruptId":"publish","prompt":{"question":"publish?","draft":"harness CLI: 3 articles, 2 pages"}},"index":5,"runIndex":0,"patchesBefore":[],"afterGap":false,"answer":{"response":true}}}
{"type":"error","command":"bogus","message":"unknown command \"bogus\""}
{"type":"value","index":6,"which":"after","key":"approved","value":true}
```

| `type` | Printed by |
|---|---|
| `session` | opening (`debug` adds the first `stop`) |
| `stop` | `debug`: `next`, `into`, `continue`, `continue all`, `answer`, `stop`, `focus`, `show` |
| `step`, `steps`, `runs`, `warnings` | `playback`: `show` / `next` / `prev` / `goto`, `steps`, `runs`, `warnings` |
| `state`, `diff`, `value`, `update` | `state`, `state diff`, `state … <key>` (and `update <key>` in `debug`), `update` |
| `set`, `frames`, `interrupts`, `breakpoints` | `debug`: `set`, `frames`, `interrupts`, `break` / `clear` / `breaks` |
| `help` | `help` |
| `error` | any command that failed: `{"type":"error","command","message","reason"?}`; `reason` is the debug API's refusal reason |

In `debug`, values JSON can't hold are made printable: an `Error` becomes
`{"name","message","stack"}`, a `bigint` a string, a repeated reference `"[Circular]"`. `quit` and
the end of input print nothing.

### Exit codes

| Code | When |
|---|---|
| `0` | the command finished; on a terminal, also when some REPL commands failed |
| `1` | a runtime error (thrown by your config, a store or `close()`); a debug session that broke; or, with commands piped in, any command that failed |
| `2` | a usage error (unknown command or flag, bad `--input`), or a config error (file not found, wrong export, missing or invalid field) |

```console
$ pnpm exec harness inspect --session s1
error: --session is not used by inspect

Usage: harness <command> [config] [options]
…
$ echo $?
2
```

## Options

| Option | Commands | Meaning |
|---|---|---|
| `--env-path <path>` | all | load environment variables from a file; repeatable (see [Secrets and env files](#secrets-and-env-files)) |
| `--session <id>` | `playback` (required), `debug` | the session to open, or to run in (default for `debug`: a new id) |
| `--input <json>` | `debug` | the initial state, as a JSON object (default: `{}`) |
| `--input-file <path>` | `debug` | the initial state, from a JSON file |
| `--agent <id>` | `playback`, `inspect` | the agent id for playback (default: the config's `agent.id` or `agentId`) |
| `--json` | all | print results as JSON, one object per line |
| `-h`, `--help` | | show the help |
| `-v`, `--version` | | show the version |

A flag that a command doesn't read is a usage error.

## Limitations

- **Local only.** `debug` runs the agent inside the CLI's process; it can't attach to an agent
  running in a server. `playback` reads stores, so it works wherever the stores can be read.
- **Don't debug live production sessions.** A session under debug is locked only inside the CLI's
  process; another process is kept out only by store claims.
- **Debug copies state** before every step it runs, so very large values in state slow it down
  (see [Debugging a run](https://github.com/noetaris-lab/harness#debugging-a-run)).
- In-memory stores can't be played back from the CLI, and sessions in the Redis session store
  can't be played back at all (no `loadHistory`).
- Plain text only: no colours, no pager. Long values are cut at 120 characters in overviews; ask
  for a key to see the full value.

## License

MIT
