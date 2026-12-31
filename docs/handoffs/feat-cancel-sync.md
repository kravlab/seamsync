# Handoff: cancel a running sync

- **Branch:** `feat/cancel-sync`
- **Fixed point:** `1a0275e`
- **Spec, ticket:** kravlab/seamsync#29 holds both. It has no parent and no
  other tickets.

## Where things are

- `src/engine/sync-cancel.ts`: the guard of one sync. `each` ends a loop
  after the item under way, `check` and the wrapped ports
  (`cancellable-ports.ts`) refuse every later step, and the Cancel wait
  abandons a sync that does not stop.
- `src/engine/engine.ts`: the pause of a cancel, and the choices kept for
  the next sync the user starts. `sync-engine.ts` is its interface.
- `src/providers/dropbox/request-timeout.ts` and `abandoned.ts`: a request
  without an answer, and an abandoned sync that sends nothing more.
- `src/engine/sync-waits.ts`, `src/obsidian/waits-store.ts`: the two new
  settings.
- `src/ui/sync-buttons.ts`: the one rule for what is offered in which
  status, used by the Sync window, the settings row (`sync-now-row.ts`) and
  the commands (`sync-commands.ts`).

## Decisions beyond the spec

The user approved these:

- The two settings are kept in a device record of their own.
- The Request timeout also applies to the requests of the connect window.
- "Cancel" stands to the left of "Sync now", so that "Sync now" stays where
  it is.
- A login that Dropbox refuses while a sync is being cancelled ends in the
  pause of the cancel.
- Files above the length limits were split with no change of behaviour:
  settings fields, strings, commands, the engine's interface, `ui-port.ts`,
  `hold.ts`, `timer.ts`, test helpers.
- `CrashPoints` in `test/fakes/` got `atStep`, which runs a test's action
  before or after a step of a sync.

## Problems found

- **A Restore cut short.** The Deletion guard's answer "Restore files" is
  not kept when the sync is cut short, so the next sync can delete the rest
  on the other side without asking. The cause is older than this branch: a
  lost network does the same. The user decided on an issue of its own:
  kravlab/seamsync#30.
- **"Sync now" during a sync.** The command used to queue a follow-up sync;
  now it is not offered. Two older plugin tests relied on that and now wait
  until the command is offered: `test/plugin/configuration.test.ts` and
  `test/plugin/snapshot-upgrade.test.ts`.

## Known limits

- The moment before "Syncing…" shows, while the Connection is loaded from
  the device, cannot be cancelled.
- A sync that hangs and is not cancelled still blocks the next Connection
  after Disconnect until it ends, for example by the Request timeout.
- A vault write handed to Obsidian before the sync was abandoned may still
  land, as the spec accepts.
- After a cancel, the lists of skipped files and conflicts can stay those of
  the sync before, until the next sync.

## Risks, and what to check in the review

- `src/engine/sync-run.ts` and `carry-renames.ts`: every loop over files,
  folders and renames has to go through `each`, so that an item under way is
  finished together with its record.
- `test/engine/cancel-every-step.test.ts` cuts a sync at the steps
  `CrashPoints` counts. Vault reads and Device store loads are not among
  them.
- Three loops have no test that fails without their `each`, as the wrapped
  ports refuse the next item anyway: forgotten entries, renames made alike
  on both sides, folders restored to the Remote. This was read from the
  code.
- On Obsidian 1.13 and later the settings row stops following the status
  before `update()` and follows again when the row is drawn. This relies on
  `update()` drawing the rows again, and was tested on the fake only.
- `src/styles.css`: the two buttons wrap where a phone's header is too
  narrow. This was not looked at on a device.
- The end-to-end scenarios start syncs by the command `sync-now`, which now
  does nothing while a sync runs. From reading them, each such call is
  repeated, runs while sync is paused, or follows a change that starts a
  sync by itself.

## Tests not seen failing

These passed at once, and no temporary change to the code they guard was
seen to fail them:

- `test/engine/cancel-abandoned.test.ts`: the abandoned sync does not take
  the next one with it.
- `test/engine/cancel-pause.test.ts`: the pause ends with a restart of
  Obsidian.
- `test/engine/cancel-every-step.test.ts`: two cases of a step that fails
  late, seen failing only under broader changes.
- `test/engine/sync-cancel.test.ts`: the assertion on a changed Connection.
- `test/providers/dropbox-request-timeout.test.ts`: the unit test of a late
  answer.
- `test/plugin/cancel.test.ts` and `test/ui/settings-tab-cancel.test.ts`:
  the assertions on typed text and focus, on their own.

## File lengths

`sync-run.ts` (1277 lines) and `connection.ts` (512) stay above the hard
limit, as before. `settings-tab.ts`, `engine.ts`, `carry-renames.ts`,
`en.ts`, `main.ts` and `test-device.ts` stay above the soft one. None is
longer than at the fixed point.

## Checks

- `pnpm typecheck`, `pnpm lint`, `pnpm knip` and Prettier on the changed
  files: clean. They cover the changed TypeScript and CSS.
- markdownlint on the README and this file: clean.
- Vitest with coverage over everything but `test/scripts`, as shared test
  helpers changed: 1597 passed, 4 skipped; the coverage thresholds hold.
- `pnpm build`, with a fake app key: passes.
- `pnpm test:e2e:desktop`: no result. Obsidian did not start in the
  environment used, so no scenario reached the plugin.
- Left out: `test/scripts`, whose inputs did not change; the Android and pair
  runs, which need an emulator and a Dropbox login; `typos`, which was not
  installed; shellcheck and shfmt, as no shell script changed.

## Suggested skills

`code-review`, `obsidian`, `vitest`, `tdd`.

## Review

- Branch: `feat/cancel-sync`
- Fixed point: `1a0275e`
- Reviewed commit: `a107119`
- Fix decision: fix all confirmed findings (10 confirmed, 2 rejected)
- Fix commits: `a03cc74`
