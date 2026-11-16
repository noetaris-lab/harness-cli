import type { UnknownReason } from '@noetaris/harness-recorder'

/** Why a state cannot be rebuilt, in plain words. */
export const REASONS: Readonly<Record<UnknownReason, string>> = {
  'trace-level': 'the run was recorded at level "trace" (path only, no updates)',
  'no-initial-state': 'the session store has no row for this run, so its starting state is unknown',
  'update-error': 'a step on the way here had an update that could not be recorded',
  'patch-error': 'a debug patch on the way here was not recorded, or does not match its step',
  'gap': 'records were lost before this step',
  'no-branch-state': 'this run resumes a fork whose branch states are unknown (the resumed run has no session-store row)',
  'missing-fork-record': 'branch steps were recorded without the fork step that merges them',
  'missing-reducer': "a key written by several fork branches has no reducer in the config's schema",
  'reducer-error': 'a reducer threw while rebuilding the state',
}
