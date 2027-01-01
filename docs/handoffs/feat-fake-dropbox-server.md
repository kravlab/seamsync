# Handoff: a local fake Dropbox

- **Branch:** `feat/fake-dropbox-server`
- **Fixed point:** `9809a6c`
- **Spec, ticket:** kravlab/seamsync#31 holds both. It has no parent and no
  other tickets.

## Where things are

- `scripts/dev-fake.mjs`: the command `pnpm dev:fake`. It bundles the server
  in memory, starts it, then starts the watching build with its address.
- `scripts/plugin-build.mjs`: the esbuild options every build shares.
- `src/providers/dropbox/addresses.ts`: Dropbox's four addresses, moved out
  of `client.ts` and `connect-step.ts`. Only `dev:fake` replaces them.
- `test/dropbox-server/`: the server. `store.ts`, `account-folder.ts` and
  `disk.ts` keep the files and the state; `server.ts`, `exchange.ts` and
  `closable-store.ts` serve requests; `failures.ts` and the `*-page.ts`
  files are the switches and the pages; `addresses.ts` maps Dropbox's hosts
  to paths of the server.
- `test/fakes/fake-dropbox*.ts`: `FakeDropbox`, split by topic with no change
  of behaviour, then extended with a state to save, standing refusals and
  refused paths.

## Decisions beyond the spec

The user approved these:

- `--host` and `--port`, by default `127.0.0.1` and `8793`. `0.0.0.0` is
  refused, as a device cannot open it.
- "No network" and "lost response" cut the connection at once. The delay,
  the wait of a 429 and the reason of a refused write are set on the page.
- "Expired access token", "reset change cursor" and "revoked login" concern
  what was issued before they were turned on, and end when turned off.
- A restart turns all failures off. They never concern the login page.
- A rename by hand counts as a deletion and an addition.
- The server's pages are in English only.
- `scripts/eslint.config.mjs` allows Node's modules in `test/dropbox-server/`.

These were made on the way and not asked about:

- `--host` takes an IP address only, no name such as `localhost`.
- When the plugin stops taking its addresses from `addresses.ts`, the build
  fails and deletes the `dist/main.js` it wrote, as that would talk to the
  real Dropbox.
- An error in the source does not end the command; it waits for the next
  change, as `pnpm dev` does.

## Tried in a real Obsidian

On the desktop only, driven by a script over Obsidian's debugging port:

- The steps of the README: two vaults, trust, Connect, login, folder, first
  sync.
- A new note went from vault A to the server and a change of it from B to A,
  both with no command. A file added and one deleted by hand reached A.
- Each failure turned on and off: offline for no network, lost response and
  server error; "Sync failed" for a refused write and the rate limit; an
  expired token and a reset cursor went unnoticed. After a revoked login the
  plugin says "Reconnect needed" and stays so when the switch is off.
- A restart of the server and Obsidian: synced with no new login.
- A slow response of 2 s: the sync took 10 s and stored its file.

"Open Dropbox" was pressed, but the script, not the system's browser, opened
the address it gave.

## Known limits

- **Phones were not tried.** The Android app's manifest allows plain HTTP.
  For iPhones the reports contradict each other. The README says so.
- If the first build of `dev:fake` fails on an error, an older
  `dist/main.js` stays and talks to the real Dropbox.
- Old revisions, unfinished listings and upload sessions do not survive a
  restart. The change log in `state.json` grows with every change.
- Case-only renames: in one request the fake refuses them (`to/conflict`);
  through a third name they work. On a disk that ignores case nothing was
  tried, and one test is skipped there.
- After a move the disk refuses, the entry comes back with a new id and
  revision, and part of a folder may be left at the new place.
- System files such as `.DS_Store` in an account's folder count as files.
- `FakeDropboxAccount.move` cuts child paths by the length of `from_path`,
  which is wrong for case forms of another length. This is older than the
  branch.

## Risks, and what to check in the review

- `scripts/esbuild.config.mjs` and `plugin-build.mjs`: `pnpm build` and
  `pnpm dev` must behave as before.
- `useServer` in `dev-fake.mjs`: no address of Dropbox may stay in the
  build.
- `disk.ts` and `account-folder.ts`: the order of writes, and what a crash
  between them leaves.
- `test/fakes/`: the split of `fake-dropbox.ts` is large. Tests that import
  it changed by an import line only.
- Duplication left: the `path/not_found` answer, and the ASCII check of
  `Dropbox-API-Arg`.
- The server has no access control. The README and a warning say so.

## Tests not seen failing

- `fake-dropbox-state.test.ts`: numbers going on after a restart, and a
  listing cut off by a restart.
- `store.test.ts`: accounts not seeing each other's files.
- `failures.test.ts`: a lost response being served only once.
- `esbuild-config.test.ts`: Dropbox's addresses in the production build and
  the absence of the fake key.
- `dev-fake.test.ts`: the rebuild after a change of `addresses.ts`.

No test covers a delayed response whose device has gone, or that `dev:fake`
lets a request under way finish when it stops. In several cycles more than
one test was written before the code.

## File lengths

Four files above the soft limit grew by an import line: `test/main.test.ts`
(374), `dropbox-connect-step.test.ts` (350), `dropbox-provider.test.ts` (398)
and `test/support/plugin-devices.ts` (344).

## Checks

- `pnpm typecheck`, `pnpm lint`, `pnpm knip`, and Prettier on the changed
  files: clean. They cover the changed TypeScript, scripts and settings.
- markdownlint on the README and this file: clean.
- Vitest with coverage, as shared fakes changed: 1837 passed, 5 skipped,
  thresholds hold. That run leaves out `shell.test.ts` and the four
  `gitleaks-pushed-*` files. In a run of all tests, 41 tests failed, all of
  them there, for lack of the command-line tools they call. The scripts they
  check did not change.
- `pnpm build`, without an app key: passes, with the usual warning.
- Left out: `pnpm test:e2e:*`, which the ticket puts out of scope; typos, for
  lack of the tool; shellcheck and shfmt, as no shell script changed.

## Suggested skills

`code-review`, `obsidian`, `vitest`, `tdd`.

## Review

- Branch: `feat/fake-dropbox-server`
- Fixed point: `9809a6c`
- Reviewed commit: `bbed0ed`
- Fix decision: fix all confirmed findings (16 confirmed, 0 rejected)
- Fix commits: `786fccd`
