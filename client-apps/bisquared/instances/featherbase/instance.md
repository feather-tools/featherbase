# bisquared/featherbase

BISquare's own instance (#1592), on Railway as `bisquared_featherbase`: Tickets from
this repository. It shipped Tasker too until Tasker left the repository to be
rebuilt (17-Dec-2026); the Tasker rows its database holds stay there, with no app
behind them. It has no settings of its own here: its sign-in
methods (Microsoft, limited to `bisquared.com`) and other configuration live in its
database and Railway variables, and a release leaves them as they are.

It is an instance so that its pre-deploy installs and upgrades the apps the image
ships. As the default image it could not move past an app version bump.
