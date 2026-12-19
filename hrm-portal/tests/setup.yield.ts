import { afterEach } from 'vitest'

// Vitest's worker -> main RPC (onTaskUpdate) has a hard 60 s timeout and its reply can only be read when the worker's
// event loop takes a turn. The parity files run many synchronous tests back to back (shifts.parity: ~25 s locally, 73 s on
// a CI runner, with zero loop turns), so the pending reply was never read and the run ended "Timeout calling onTaskUpdate"
// (exit 1) with every test passing. One macrotask turn after each test bounds the gap to the longest single test.
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
