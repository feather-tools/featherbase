## Context

The shared job of #1887 moves a client's repository to a newer Featherbase version. A client's host (Railway) deploys the moment the branch it follows moves, before any job can act.

```mermaid
flowchart TD
  app["A merge into the client's main"] --> newer{"Newer Featherbase<br/>published?"}
  timer["Every morning"] --> newer
  newer -->|no| move["Deploy branch moves to main"]
  newer -->|yes| test["Build and test the apps on it"]
  test -->|pass, may go by itself| pin["Version moved on main,<br/>deploy branch moved to it"]
  test -->|pass, must wait| pr["Pull request to the owner;<br/>deploy branch moves to main as it is"]
  test -->|fail| issue["Issue to the owner;<br/>deploy branch moves to main as it is"]
```

## Decisions

1. **The host deploys a branch only the job moves** (owner, 02-Jan-2027). Rejected: the host keeps following `main` and the job pushes the newer version after it, which deploys twice for one merge, and the site is away twice. Rejected: building from a moving image tag, after which nobody can tell which version a site ran, the same commit builds differently on another day, and going back may not go back.

2. **A merge in Featherbase alone starts nothing** (owner, 02-Jan-2027). Its changes come with the next app merge, or with the morning timer. Rejected: every Featherbase merge deploys every site, some twenty deploys on a busy day.

3. **When the update does not go, the deploy branch still moves to `main` as it is.** An app change is never held by a Featherbase version that fails or waits. That commit is not built again by the job: the host's own build is its test, and the job tells the owner when the host does not take it. Rejected: a second build in the job on the version the site has, which doubles the wait for what the host checks anyway.

4. **A run that finds `main` moved on sends nothing.** The merge that moved it started a run of its own, and that run takes everything up. Rejected: sending what was tested, which would deploy a commit that is already behind and then deploy again.

5. **The deploy branch moves forward only.** One that holds a commit `main` does not have is left alone and the run fails, saying so. Rejected: forcing it, which throws away what a person put there.

6. **The host's word is waited for in a job of its own, outside the one-at-a-time delivery.** Rejected: waiting inside the delivery, which would hold the next merge back for as long as the host builds.

7. **A deploy the site did not take has an issue of its own.** It stays apart from the one message about updates, so that neither closes the other.

## Risks

- GitHub's own token pushed a commit that adds a workflow file to the deploy branch in the trial (02-Jan-2027). One that changes an existing workflow file was not tried; should it be refused, the run fails and a person moves the deploy branch.
- The test is the client's own image build on GitHub's machine, which can be several times slower than on the host: 17 minutes for one client in the trial, against 4 on its host.
- "Can be undone: yes" is the author's word (#1887). With the owner's choice "none waits" not even a "no" stops an update: that choice is for a site with nothing to lose.
