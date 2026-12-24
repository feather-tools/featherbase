## 1. Who is told

- [x] 1.1 Server tests: losing read access stops events; a shared row is heard until the share ends
- [x] 1.2 A row channel and its events follow the row read the API serves for someone without the Table

## 2. The kit's live reads

- [x] 2.1 Move the realtime client into the kit
- [x] 2.2 Client tests: subscribers are told after a reconnect; a refused socket is not reopened
- [x] 2.3 The client tells subscribers after a reconnect, and stops on a refusal
- [x] 2.4 Scenario: a Task and its tags kept current on a package's page, across a dropped connection
- [x] 2.5 `PlatformCalls.listen`, the `live` read option and `usePlatformLive`; the Admin and the page client listen; tag changes publish; Tags use it
