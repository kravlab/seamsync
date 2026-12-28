# Handoff: the phone's menu always said "Not connected"

- **Branch:** `fix/mobile-ribbon-status`
- **Fixed point:** `52a07c0`
- **Spec, ticket:** none; the ribbon was specified in
  `.scratch/vault-sync-impl/issues/14-sync-window-notices-and-reconnect.md`,
  whose last comment records this result.

## Root cause

On a phone Obsidian shows the ribbon as a menu, built each time from its
own records (`app.workspace.leftRibbon.items`). A record takes the name and
icon given to `addRibbonIcon` once. The plugin registered its entry with
the first status, "Not connected", and then updated only the element
`addRibbonIcon` returns, which a phone never shows. The status itself was
right all along. The navigation bar's quick action kept its first icon for
the same reason.

The tests missed it: the fake had no such records, and the Android and
pair runs read the element's label.

## Decisions

- The entry shows the live status through Obsidian's records, though they
  are not part of its plugin API. Only `src/obsidian/ribbon-menu-entry.ts`
  touches them.
- The entry is registered under the plugin's name with the neutral icon
  `folder-sync`. In an Obsidian without the records it stays that way and
  states no status.
- Adding the entry again under a new title was tried and rejected: the
  record of a removed entry stays in the menu.
- The element's label stays the bare status, which the Android and pair
  runs match.

## Risks, and what to check in the review

- The entry's id changes once, from `seamsync:Not connected` (or its
  translation) to `seamsync:Seamsync`. A user who hid or reordered it, or
  made it the quick action, has to do so again.
- Not checked on a physical Android or iOS device.
- `test/fakes/obsidian.ts` is above the file length limit; it got shorter
  by moving the ribbon to `test/fakes/fake-ribbon.ts`.

## Checks

- Prettier, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, and markdownlint on
  the README and this file: clean.
- Vitest, the whole suite, since every test loads the changed
  `test/fakes/obsidian.ts` through the setup file: 1530 passed, 4 skipped,
  41 failed. All failures are in `test/scripts`, which this branch does not
  touch: `shellcheck` and `shfmt` were not installed, and the installed
  `gitleaks` had no `git` command.
- `test/e2e/desktop/ribbon-status.test.ts` in Obsidian 1.14.4 and 1.16.2:
  passes, and fails on the old code.
- The other desktop scenarios, with a dummy app key: three tests fail, the
  same on the old code. `connect-error` expects
  `ERR_INTERNET_DISCONNECTED` and got a proxy error, as a proxy was set in
  the environment. The two `onboarding-help` tests that open the onboarding
  from "Show the four habits again" time out; their cause was not looked
  into.
- Left out: the Android and pair runs, which need an emulator and a Dropbox
  login; `typos`, which was not installed.

## Suggested skills

`code-review`, `obsidian`, `vitest`.

## Review

- Branch: `fix/mobile-ribbon-status`
- Fixed point: `52a07c0`
- Reviewed commit: `3eaaee9`
- Fix decision: fix all confirmed findings (7 confirmed, none rejected)
- Fix commits: `052a490`
