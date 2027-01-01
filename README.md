# Seamsync

Sync a vault across devices through a cloud storage service.

Seamsync is an Obsidian plugin that keeps one person's vault the same on all
of their devices, desktop and mobile. This release syncs through Dropbox.

## Features

- **Dropbox, App Folder access.** The plugin reaches only
  `Apps/<app folder name>` in Dropbox. Each synced vault (a Remote) is a
  subfolder there, chosen or created when you connect. It asks for the
  `files.metadata.read`, `files.content.read`, `files.content.write` and
  `account_info.read` scopes and nothing else.
- **A plain mirror.** The Remote holds the vault's files at the same paths,
  readable in Dropbox itself. The plugin's own data lives in one `.seamsync`
  folder there; do not modify it.
- **Automatic sync.** Seamsync syncs when the vault opens, after an edit once
  the post-edit pause has passed, on a polling interval while Obsidian is
  open, when the app becomes visible and when the network comes back.
  Offline, it retries quietly with backoff.
- **Text merge.** Concurrent edits to text files are merged line by line
  against the last synced version. Lines both devices changed become
  conflict blocks (`<<<<<<<`, `=======`, `>>>>>>>`) that you resolve in the
  editor: keep one side, keep both, or edit.
- **Conflict copies.** A file that cannot be merged, such as an image or a
  PDF, keeps the other device's version at its path, and this device's
  version is kept next to it as
  `Name (conflict <device name> YYYY-MM-DD HHmm).ext`.
- **Deletion guard.** A sync that would delete more than a set number or
  share of files on either side pauses and asks first. The first sync
  never deletes anything and shows a preview before it starts.
- **Configuration folder sync, opt-in.** Settings and hotkeys, themes and
  snippets, and plugins each sync only if you turn them on. The workspace
  layout never syncs. Other plugins' settings may hold secrets, which are
  then copied to Dropbox.
- **Shared settings.** An ignore list in `.gitignore` syntax, the
  extensions treated as text, the size limit and how to handle names
  Dropbox cannot store apply to every device.
- **Sync window.** Conflicts, skipped files, an activity log with a
  "Copy for a bug report" action, and help.
- **Languages.** English and Russian, chosen from Obsidian's language.

Dot-files and dot-folders such as `.git` and `.trash` never sync, except
the configuration folder categories you turn on.

## Disclosures

- **Network use.** Seamsync sends the vault's files over the network to
  your Dropbox, and downloads from it the files your other devices
  synced. Its only network requests go to Dropbox.
- **Dropbox account.** Seamsync needs a Dropbox account: without one,
  it cannot sync.
- **Vault enumeration.** Seamsync lists every file and folder Obsidian
  shows in the vault, and everything in the configuration folder,
  because it syncs the whole vault: each sync compares this list with
  the Remote and the sync snapshot to find what changed. Listing is
  not syncing: configuration categories you have not turned on are
  listed but not synced.
- **Clipboard.** Seamsync writes to the clipboard only when you select
  **Copy error** in the connect window or **Copy for a bug report** in
  the sync window, and reads it only when you select **Paste** in the
  connect window.

## Installation

Seamsync is not in the Obsidian community plugin list. To install it,
download `main.js`, `manifest.json` and `styles.css` from a release of
this repository and copy them into `<vault>/.obsidian/plugins/seamsync/`,
then enable **Seamsync** in **Settings → Community plugins**. A build
from source (see [Development](#development)) connects to Dropbox only
when it is built with `SEAMSYNC_DROPBOX_APP_KEY` set.

It needs Obsidian 1.11.4 or later.

## Usage

1. Open **Settings → Seamsync** and select **Connect**.
2. Select **Open Dropbox**, allow access, copy the code Dropbox shows and
   paste it into the **Code** field.
3. Choose an existing folder or create a new one, and name this device.
4. Read **Before you sync**, review the first sync preview and start it.

Repeat on every other device, choosing the same folder.

The refresh token is kept in Obsidian's secret storage on the device. It is
not written to the vault, to the plugin's `data.json` or to Dropbox.
**Disconnect** revokes it.

### Commands

| Command                                                         | What it does                                                                                                         |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Sync now                                                        | Syncs right away. Also lifts the pause of the deletion guard or of a cancel. Offered only while no sync runs.        |
| Full reconcile                                                  | Syncs by listing the whole Remote instead of reading the change feed. Offered only while no sync runs.               |
| Cancel sync                                                     | Cancels the sync under way and pauses automatic syncs until the next sync you start. Offered only while a sync runs. |
| Open sync window                                                | Opens the sync window.                                                                                               |
| Show conflicts / Show skipped files / Show activity / Show help | Opens the sync window on that tab.                                                                                   |
| Next conflict / Previous conflict                               | Moves between conflict blocks in the open note.                                                                      |
| Restore local configuration                                     | Restores this device's version of a configuration file replaced in a conflict.                                       |
| Reconnect to Dropbox                                            | Offered only when Dropbox asks for a new login.                                                                      |

On desktop the status bar shows the sync state, on a phone the Seamsync
entry of the ribbon menu, on a tablet the ribbon icon; selecting it opens
the sync window.

### Settings

This device only:

| Setting                                                             | Default | Range       |
| ------------------------------------------------------------------- | ------- | ----------- |
| Post-edit pause (seconds)                                           | 2       | 1 to 60     |
| Polling interval (seconds)                                          | 60      | 10 to 3600  |
| Cancel wait (seconds)                                               | 10      | 1 to 600    |
| Request timeout (minutes)                                           | 10      | 1 to 60     |
| Per-request limit (MiB)                                             | 16      | 1 to 19     |
| Deletion guard: files                                               | 100     | 1 to 100000 |
| Deletion guard: percent                                             | 50      | 1 to 100    |
| Sync settings and hotkeys / Sync themes and snippets / Sync plugins | off     |             |

All devices, stored on the Remote and saved with **Apply to all devices**:

| Setting                    | Default            |
| -------------------------- | ------------------ |
| Names Dropbox cannot store | Skip and list them |
| Text files                 | `md`, `txt`        |
| Ignore list                | empty              |
| Size limit (MiB)           | 100                |

## How it works

The design is recorded in [docs/adr/](docs/adr/) and the terms in
[GLOSSARY.md](GLOSSARY.md):

- [ADR 0001](docs/adr/0001-sync-through-provider-abstraction.md): the sync
  engine talks to storage only through a provider contract; Dropbox is the
  one provider built.
- [ADR 0002](docs/adr/0002-remote-mirror-with-listing-based-change-detection.md):
  the Remote is a plain mirror, and changes are found by comparing its
  listing or change feed with each device's own snapshot.
- [ADR 0003](docs/adr/0003-device-journals-instead-of-locks.md): device
  journals for providers without conditional writes. This is the design
  only; this release does not build it, and Dropbox uses conditional writes.
- [ADR 0004](docs/adr/0004-dropbox-app-folder-access.md): Dropbox App
  Folder access instead of Full Dropbox.
- [ADR 0005](docs/adr/0005-keyless-build-and-attested-ci-release.md): a
  build from source has no Dropbox app key and cannot connect; releases
  are built by a GitHub Actions workflow, which attests `main.js` and
  `styles.css`.

## Development

Tools: Node.js, pnpm, lefthook, gitleaks, typos, shellcheck and shfmt,
at the versions pinned in [mise.toml](mise.toml). With [mise](https://mise.jdx.dev/):

```bash
mise install
```

```bash
pnpm install --frozen-lockfile
```

```bash
lefthook install
```

`mise run setup-dev` does all three.

The build bundles a Dropbox app key, which is never committed. Set
`SEAMSYNC_DROPBOX_APP_KEY` in the environment or in a git-ignored `.env`
file. A build without it succeeds with a warning, but cannot connect to
Dropbox: its connect window says so. The app must have App Folder access.

| Command              | What it does                                                                       |
| -------------------- | ---------------------------------------------------------------------------------- |
| `pnpm build`         | Type-checks, then bundles the plugin into `dist/`, minified.                       |
| `pnpm dev`           | Rebuilds `dist/` on every change, with inline source maps.                         |
| `pnpm dev:fake`      | Rebuilds like `pnpm dev`, for a fake Dropbox server it starts (see Testing).       |
| `pnpm vault:manual`  | Creates a test vault in `.e2e/manual-vault/`, its plugin folder linked to `dist/`. |
| `pnpm typecheck`     | Type-checks.                                                                       |
| `pnpm lint`          | Lints with `eslint-plugin-obsidianmd`; any warning fails.                          |
| `pnpm lint:md`       | Lints the tracked Markdown files.                                                  |
| `pnpm lint:sh`       | Lints the shell scripts and checks their format.                                   |
| `pnpm spell`         | Spell-checks with typos.                                                           |
| `pnpm knip`          | Finds unused files, exports and dependencies.                                      |
| `pnpm format`        | Formats the tracked files with Prettier.                                           |
| `pnpm format:check`  | Checks the format, changing nothing.                                               |
| `pnpm test`          | Runs the unit and plugin tests.                                                    |
| `pnpm test:coverage` | Runs the tests; fails below the coverage thresholds.                               |

`mise run check` runs every check that changes nothing.

The git hooks (lefthook.yml) check:

- pre-commit: formats the staged files (Prettier, shfmt), then scans
  them for secrets (gitleaks), spelling, Markdown and shell lint, and
  runs the type check, lint and tests;
- commit-msg: Conventional Commits, subject up to 50 characters, body
  lines up to 72, and no Claude Code session link;
- pre-push: the build, the tests with coverage, knip, `pnpm audit`, and
  a secret scan of the commits being pushed.

Releases are built by the GitHub Actions workflow
[.github/workflows/release.yml](.github/workflows/release.yml), started
by pushing a tag equal to the version in `manifest.json` and
`package.json` (`X.Y.Z`, no `v` prefix). It takes the key from the
repository's Actions secret `SEAMSYNC_DROPBOX_APP_KEY`, which the
maintainer creates in the repository's settings, and stops when that
secret is unset or empty, attests `main.js` and `styles.css`, and
creates a draft release, which the maintainer publishes by hand.

## Testing

- `pnpm test` runs the unit tests and the tests of the whole plugin on a
  fake vault and a fake Dropbox: no network, no Obsidian. The pre-commit
  hook runs it.
- `pnpm test:e2e:desktop`, `pnpm test:e2e:android` and
  `pnpm test:e2e:pair` drive a real Obsidian on the desktop and on an
  Android emulator. They run on Linux only and need a setup done once:
  see [test/e2e/README.md](test/e2e/README.md).

### Trying the plugin without Dropbox

`pnpm dev:fake` starts a fake Dropbox server on this computer and a build
of the plugin that talks to it, rebuilt on every change like `pnpm dev`.
It needs no Dropbox account, no app key and no internet; the rest of the
plugin is as in a normal build.

1. Run `pnpm dev:fake` and leave it running. It prints the address of its
   page and the folders with the files. **Ctrl+C** stops the server and
   the build.
2. In another terminal, create two test vaults with
   `pnpm vault:manual .e2e/vault-a` and `pnpm vault:manual .e2e/vault-b`.
3. Open both folders as vaults in Obsidian, each in its own window, and
   trust their plugins.
4. In each vault, open **Settings → Seamsync** and select **Connect**.
   The login page offers two test accounts, `first` and `second`. Choose
   the same one in both vaults, copy the code it shows into the **Code**
   field, and choose the same folder.

Both vaults' plugin folders are links to `dist/`. After a rebuild, turn
Seamsync off and on in **Settings → Community plugins** in each vault.
`dist/` keeps the build for the fake server until the next `pnpm build` or
`pnpm dev`.

`--port <port>` gives another port than `8793`, and `--host <address>`
another IP address of this computer than `127.0.0.1` to listen on and
build with. The server has no password and no encryption: with `--host`,
anyone on the network can read and change its files. Use it for test
files only.

**The files** are in `.e2e/fake-dropbox/accounts/<account>/`, as ordinary
files and folders. What you add, change or delete there counts as a change
by another device, also while the server is stopped; a rename counts as a
deletion and an addition, unless only the case changes. Ignored are links
and, of names that differ only in case, all but one; they move with their
folder or are deleted with it. Logins, revisions and the change feed are
in `.e2e/fake-dropbox/state.json`, so everything goes on after a restart.
To start over, stop the server and delete `.e2e/fake-dropbox/`.

**The failures page** is the address the command prints. It says what each
failure does and turns it on and off while Obsidian runs. All start off.

**On a phone** in the same network, build with the computer's address, for
example `pnpm dev:fake --host 192.0.2.7`, and copy the three files of
`dist/` into the vault's `.obsidian/plugins/seamsync/`. This has not been
tried yet. The server uses plain HTTP: Obsidian 1.16.2 for Android allows
it by its manifest; whether Obsidian on an iPhone does is not known.

### Manual testing on an iPhone

There is no automated iOS run. To try a build on an iPhone
whose vault is local to the phone, the third-party plugin
[Mobile Hot Reload](https://community.obsidian.md/plugins/mobile-hot-reload)
serves it from a desktop Obsidian:

1. On the desktop, run `pnpm build`, then `pnpm vault:manual`: it
   creates a test vault in `.e2e/manual-vault/` whose
   `.obsidian/plugins/seamsync` is a symbolic link to this
   repository's `dist/`, and prints its path. Open that folder as a
   vault in Obsidian. Install Mobile Hot Reload, set it to
   **Server**, turn off auto-detection and add `seamsync` to the
   watched plugins.
2. On the iPhone, install Mobile Hot Reload, set it to **Client**
   with the URL `http://<desktop-address>:8080`, wait for
   `seamsync` to arrive and enable it once in
   **Settings → Community plugins**.
3. Run `pnpm dev` with the app key set (see Development). Each
   rebuild of `dist/` reaches the phone within a few seconds and
   reloads the plugin.

The server has no authentication and no TLS, and the client runs
whatever plugin code it receives: reach the desktop only over a
network you trust, such as a VPN.

## License

[MIT](LICENSE)
