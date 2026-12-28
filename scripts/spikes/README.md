# Provider spikes

Throwaway, opt-in checks against live providers. The app never imports these files.
They print capabilities, counts and timings only: never keys, and never Google Maps content.

```sh
node --env-file=.env scripts/spikes/deepseek.mjs
node --env-file=.env scripts/spikes/vertex.mjs [model ...]
node scripts/spikes/kiwi.mjs
node --env-file=.env scripts/spikes/maps.mjs
node scripts/spikes/ota.mjs
```

Results are summarised in `docs/spikes/provider-findings.md`.
