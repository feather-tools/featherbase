## Context

A client's repository pins one platform commit in its `Dockerfile`. Its host (Railway) builds that `Dockerfile` on each push to `main`, and the build runs the apps' tests.

```mermaid
flowchart LR
  file["Client's small file<br/>when, and what may go live"] --> job["Shared job<br/>(this repository)"]
  job --> build["Client's own image build,<br/>its apps' tests in it"]
  build -->|passes, can be undone,<br/>owner allows it| main["Client's main:<br/>the site updates"]
  build -->|passes, else| pr["Pull request:<br/>the owner presses Merge"]
  build -->|fails| issue["Issue: what failed"]
  pr --> main
```

## Decisions

1. **Safe means: every test passes and every database change can be undone** (owner, 28-Dec-2026). Rejected: any database change waits, which the issue began with. On 8 of the 16 working days in the month before, there was one, so the owner would be asked about every second update.

2. **A database change says so itself, in two comment lines in its file.** `Changes:` and `Can be undone: yes|no`, with the reason. Rejected: writing a down step for each change, which is code nobody runs until the worst moment; and guessing from the SQL alone, which can't see that a note stops being private. The mark is the author's word, and with decision 1 it decides what goes live unattended. So what can be read from the SQL is refused when it contradicts a "yes": dropping or renaming something, deleting rows, changing a column's type, or making a column required.

3. **The test is the client's own image build.** Rejected: a second recipe in the job, which would drift from the one the host runs.

4. **Two jobs, and only the second may write.** The first builds and tests other people's code with read access only, and hands over a patch. The second runs none of it, and refuses a patch that touches anything but the version, the packed packages and the lockfile. What a bad package could still do is change those packed files. Rejected: one job, where every installed npm package would hold the right to write to the client's repository.

5. **The owner says yes by merging a pull request** (owner, 28-Dec-2026). Rejected: an issue only, which needs a further step each time. A failing update is an issue instead, since a private repository on GitHub's free plan has no draft pull requests and a Merge button would be wrong there.

6. **A version another site has run first** (Jeyarama, later; not built). The job would read, with a read-only deploy key, which versions the other repository's `main` has pinned, and take the oldest of those it ran in the last N days: that one has run, and was not gone back on. Rejected: asking the other site, which does not say its version to strangers and has no history.

## Risks

- The mark can be wrong. The daily backup is what is left then, and it loses what was entered since.
- The job follows this repository's `main`, as the image does: whoever can merge here can change every client's site.
