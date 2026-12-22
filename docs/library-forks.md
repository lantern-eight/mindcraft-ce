# Library Forks

The Minecraft libraries this fork runs on (mineflayer, its pathfinder, minecraft-data, the protocol libraries,
the prismarine-* pieces) don't have released versions with everything it needs: newer Java versions, the
Bedrock Edition work, and fixes of this fork's own all sit in pull requests that aren't merged yet. So this
fork installs each such library from a fork of its own under [lantern-eight](https://github.com/lantern-eight),
all kept the same way. This page says how. Each fork's `FORK.md` lists what that fork carries.

## The Forks

| Library | Fork | Upstream |
|---|---|---|
| minecraft-data (the data) | [lantern-eight/minecraft-data](https://github.com/lantern-eight/minecraft-data) | PrismarineJS |
| minecraft-data (the package) | [lantern-eight/node-minecraft-data](https://github.com/lantern-eight/node-minecraft-data) | PrismarineJS |
| minecraft-protocol | [lantern-eight/node-minecraft-protocol](https://github.com/lantern-eight/node-minecraft-protocol) | PrismarineJS |
| prismarine-registry | [lantern-eight/prismarine-registry](https://github.com/lantern-eight/prismarine-registry) | PrismarineJS |
| prismarine-block | [lantern-eight/prismarine-block](https://github.com/lantern-eight/prismarine-block) | PrismarineJS |
| prismarine-chunk | [lantern-eight/prismarine-chunk](https://github.com/lantern-eight/prismarine-chunk) | PrismarineJS |
| prismarine-physics | [lantern-eight/prismarine-physics](https://github.com/lantern-eight/prismarine-physics) | PrismarineJS |
| prismarine-item | [lantern-eight/prismarine-item](https://github.com/lantern-eight/prismarine-item) | PrismarineJS |
| prismarine-windows | [lantern-eight/prismarine-windows](https://github.com/lantern-eight/prismarine-windows) | PrismarineJS |
| bedrock-protocol | [lantern-eight/bedrock-protocol](https://github.com/lantern-eight/bedrock-protocol) | PrismarineJS |
| mineflayer | [lantern-eight/mineflayer](https://github.com/lantern-eight/mineflayer) | PrismarineJS; the Bedrock adapter is Pix3lPirat3's |
| mineflayer-pathfinder | [lantern-eight/mineflayer-pathfinder](https://github.com/lantern-eight/mineflayer-pathfinder) | PrismarineJS |

The tag each one is pinned at is in `package.json`, and why, in [core-hooks.md](core-hooks.md#dependencies-pinned-to-a-branch).

## How Each Fork Is Kept

Every fork has the same branches:

| Branch | What it is | Rule |
|---|---|---|
| `master` | Upstream's `master`, exactly | Never committed to. Moved only to follow upstream |
| `fix/<name>` | One fix of this fork's, cut from upstream `master` | What is offered upstream as a pull request |
| `bedrock-fix/<name>` | One fix to someone else's unmerged branch (the Bedrock adapter, Bedrock physics), cut from that branch | Offered to that branch's owner |
| `integration` | Upstream, plus every change taken, for **both editions** | The only branch this fork installs from. Changes come in by merge commit only: never rebased, never force-pushed |

- **A release of a fork is a tag on `integration`**: `v<the package's version>-int.<n>`, such as
  `v4.39.0-int.1` ("int" for integration). The version is the upstream one `integration` is built on; `<n>`
  starts at 1 for each upstream version and counts up with each release of the fork on it, so a fork that moves
  to upstream 4.40.0 starts again at `v4.40.0-int.1`. Annotated, never moved.
  `package.json` names the tag, and `package-lock.json` holds the commit it points at.
- **`FORK.md`**, on `integration`, is the fork's record: why it exists and what it's built on, one row for
  every change it carries (where it came from, its pull request upstream and that pull request's state, which
  edition it matters to, and when it can go), and its releases. A change and its row come in the same merge.
- **Offers upstream are tracked there.** A fix of this fork's to a library gets its row in that fork's
  `FORK.md`, not in this repository. [upstream.md](upstream.md) keeps the offers to Mindcraft-CE.
- **Both editions use the same tags.** There is one set of pins, so the Java bot also runs on
  the libraries' Bedrock code (the adapter in mineflayer, Bedrock physics, the Bedrock registry). That code is
  behind the edition, and the live suites on both editions are what show it stays there.

## Doing Things

**A fix to a library.** In a clone of the fork (outside this repository, with the original as the `upstream`
remote):

1. Branch `fix/<name>` from `upstream/master` (or `bedrock-fix/<name>` from the branch it fixes). Write the test
   first, in the library's own style, and see it fail; then make the fix.
2. `git merge --no-ff fix/<name>` into `integration`, adding the fix's row to `FORK.md` in that merge. Run the
   library's **whole** suite and its lint there, before the merge and after it (see "Testing a Fork" below). What
   fails after must have failed before, and be named in `FORK.md`.
3. Tag the next `v<version>-int.<n>`, add it under Releases in `FORK.md`, push the branch and the tag.
4. Here, on a working branch: point `package.json` at the new tag, `npm install`, and test as for any change
   (unit, then the live suites on both editions).
5. Once a release of this fork has it, offer `fix/<name>` upstream, and put the pull request in its row.

**Someone else's pull request.** Fetch it (`git fetch upstream pull/<n>/head:pr/<n>`), merge it into
`integration` with a row that names the commit taken, then steps 3 and 4. If the pull request moves on and the
newer head is wanted, merge it again.

**Upstream moved.** Move the fork's `master` to upstream's, merge `master` (or the release tag) into
`integration`, mark the rows upstream has now merged, then steps 3 and 4. A row upstream has merged and
released comes out of `FORK.md` at the next tag; when every row is gone, the pin goes back to the npm release
and the fork's job is done.

**A change that must not bring the rest of its branch with it** (a fix cut from a `master` that is ahead of
what `integration` has taken, or a release of one fix alone while other work on `integration` waits): put it on
a branch cut from the commit it is to sit on (`take/<name>`, from `integration` or from the last tag), by
`git cherry-pick -x` or by merging the fix branch there, tag that if it is the release, and merge the branch
into `integration`. Every fork is built on upstream's `master`, so this is the exception.

**A new game version.** Versions are data folders and feature flags inside one codebase, not branches: the
pull requests for the new version are merged into `integration` like any other, the overlap with what is there
settled once in the merge, and the old version keeps working beside it.

**minecraft-data's data.** `node-minecraft-data` is what is installed, and it carries the data as files (npm
installs a GitHub dependency from a tarball, which has no submodules). After a change to `minecraft-data`'s
`integration`, its `tools/carry-data.sh` copies that data in; then tag both.

## Testing a Fork

Most changes to these libraries come out of work on this fork, where one scene passing shows the change does what it
was made for. It doesn't show what else the library does still works, and other people's bots run on the fixes
offered upstream. So a change to a library is tested as the library's own maintainers would: all of its tests, not
the ones beside the change.

- **Each library has its own suite, and they differ a lot:** thousands of tests in some, a few dozen in others, some
  offline and some that download and start game servers. Each `FORK.md` says under "Testing" how to run its own, what
  it takes, how many pass, and what fails before any change of ours. Update the counts when they change.
- **Install the other forks at the versions `package.json` here pins,** as `overrides`, so a library is tested with the
  ones it runs with.
- **Run the tests that start real servers too** when the change could reach them: the login, the protocol, chunks,
  movement, digging, containers. They need Java, or a Bedrock server's download, and minutes instead of seconds.
- **Leave `CI` unset:** `bedrock-protocol` plays only some of its versions with it.
- A library with hardly any tests for what is being changed gets them with the change.

## Patches

Mindcraft-CE patches some of these libraries in `patches/`, applied at install. Its patches stay there, made
again for each new pin's line numbers, so a merge of Mindcraft-CE's code goes in cleanly. A change of this
fork's own to a library never goes into a patch: it goes into the fork, as above.
