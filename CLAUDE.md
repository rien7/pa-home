# Rules for agents working in this repository

- `protocol/` is types only: no IO, no runtime imports. Change it in one step with the daemon mappers (`daemon/src/snapshot.ts`) and the app.
- The daemon sends facts (ids, times, kinds, raw text). Every word a person reads is chosen in the app (`app/data/words.ts`, the screens). The exceptions are text the kit writes into the record when it happens (approval asks, their options, the lines about a held call, what stands for a file in a messenger's message, the lines about two agents talking on), and what tells an agent of a todo given to it: that is given in `daemon/src/approval-text.ts`, the kit's through its own text option.
- The app holds no agent state: what it shows comes from the snapshot, what it does goes out as a `Command`.
- Fixtures and test data are synthetic. Never commit real config (`pa.config.json`), `host.db`, agent data, transcripts or screenshots of real use.
- Read `app/design/design.md` before changing the UI; check rendered frames with `seji shot desk/<frame>` and `seji check --a11y`.
- Every daemon behaviour has a test in `daemon/test`, every app flow in `app/test`. Run `bun run check` before committing.
- This repository is public and has no OTA: no `.nshpkg` packages, no code that fetches them, no keys for them. A release is a tag (`docs/releases.md`): the desktops update from its archives, and an app built on pa-home moves onto the tag in its own repository and sends it to its phones from there. A fix to what pa-home draws is made here, not in such an app.
- Commit only the files you changed.
