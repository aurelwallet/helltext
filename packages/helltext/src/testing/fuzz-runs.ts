import * as fc from "fast-check";

// FUZZ_RUNS: every property test runs that many times, for long fuzzing
// runs. Those that set their own count read it too.
if (process.env.FUZZ_RUNS) {
  fc.configureGlobal({ numRuns: Number(process.env.FUZZ_RUNS) });
}
