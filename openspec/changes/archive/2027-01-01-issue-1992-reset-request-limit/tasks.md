## 1. Tests first

- [x] 1.1 `apps/server/test/scenarios/reset-request-limit.test.ts`: one bound test per scenario
- [x] 1.2 `apps/web/test/password-reset-journey.test.tsx`: the sign-in page says a request was refused

## 2. Platform

- [x] 2.1 The route takes the sign-in limit per place and the one per name and place, and declares that it is public
- [x] 2.2 The sign-in page shows a refused request

## 3. Checked

- [x] 3.1 On a running server over HTTP: refused past the limit, no email past it
