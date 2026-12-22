# Firestore rules live log (written by .github/workflows/publish-firestore-rules.yml)

- `live/LATEST.rules` + `live/LATEST.json`: the live ruleset as last fetched.
- `live/ROLLBACK-live-*.rules`: every live text seen before a run (rollback copies).
- `runs/<request id>/result.json`: the outcome of each run.
- `LEDGER.md`: one row per release made by the workflow.

Never edit by hand.
