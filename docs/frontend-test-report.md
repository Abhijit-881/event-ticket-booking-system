# Frontend verification report

Task 6.8.3 tested source commit `73eafe2ce6ec7f619041e8e8d5b5088c41ff4938`. Durations below are the measured Vitest run durations. The two focused runs repeat tests from the complete suite.

| Run | Suites | Passed | Failed | Skipped | Duration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Complete frontend | 11 | 307 | 0 | 0 | 43.12 seconds |
| Focused authentication | 2 | 62 | 0 | 0 | 42.51 seconds |
| Focused My Bookings | 1 | 30 | 0 | 0 | 43.49 seconds |

The complete suite used `pnpm --filter web test --pool=threads` from the workspace, equivalent to `pnpm test --pool=threads` in `apps/web`. Vitest uses jsdom, React Testing Library, jest-dom assertions, and user-event interactions. Suites cover shared components, layout, routing, the API client, registration and session lifecycle, event discovery, ticket purchase, booking history and cancellation, and admin event and inventory workflows. Frontend tests use mocked Fetch or mock the client at the request boundary. These runs establish frontend behavior against simulated API responses. Live frontend–backend integration remains pending for Phase 7.

Frontend coverage was not measured because the Vitest coverage providers are not installed. Frontend coverage percentages are unavailable.

## Quality checks

| Check | Verified result |
| --- | --- |
| ESLint | Passed |
| TypeScript | Passed |
| Production build | Passed, 122 modules transformed in 1.25 seconds |
| `git diff --check` | Passed |

## Browser verification and corrective regressions

Chrome checks used mocked Fetch and an unreachable synthetic API origin. At 390px, 768px, and 1440px, the review exercised navigation, event details, purchase confirmation, and My Bookings. Keyboard checks confirmed dialog dismissal with Escape and focus restoration. Browser verification used no live backend or database.

Two failing route tests reproduced a sign-in fallback to `/events` from `/bookings/` and `/events/:id/`. Both passed after route matching accounted for trailing slashes. Existing unsafe-path and ADMIN controls kept passing. Chrome also verified preservation of the original query and fragment.

Chrome reproduced a 12 px overlap into the date column at 390px and 768px using the exact booking total `21474836469978525163.53`. After the fix, the total wrapped inside its column without truncation or rounding. At 1440px it still fit on one line. The layout fix was verified by browser geometry, and the routing fix by the committed RED tests and browser checks.

| Viewport width | Total text right edge before → after | Total column right edge | Date column left edge |
| ---: | ---: | ---: | ---: |
| 390 px | 208 → 173 px | 180 px | 196 px |
| 768 px | 216 → 181 px | 188 px | 204 px |
| 1440 px | 360 → 360 px | 429 px | 445 px |

## TDD evidence

The commits below record representative failing tests (RED) and the implementations that made them pass (GREEN). Hashes and subjects come from the feature branch history.

| Feature | RED | GREEN |
| --- | --- | --- |
| Reusable UI | `bb89cedbcb06d492bc61ba8d4040c3daa0e5ae7e` `test(ui): [RED] define reusable component and layout behavior` | `aa99389a28ea8278bcf9882e225286e30f384ca2` `feat(ui): [GREEN] implement accessible design system and reusable components` |
| Routing | `28d5c0a26efe96334052fcdebcae6cfe5be6ab7b` `test(routing): [RED] define application routes and navigation behavior` | `01c1d299168867a753c21f4b573d0046abd4d21d` `feat(routing): [GREEN] implement application routes and responsive navigation` |
| API client | `9bd58cba235569b33bb678bf79e3a0a44963b038` `test(api): [RED] define centralized API client behavior` | `374cfa9a910b3d596bf6c2b3da07b3ff59992f1c` `feat(api): [GREEN] implement centralized typed API client` |
| Authentication | `257498ad3b2d9689a7fb5e0721b16af669a0cf6b` `test(auth): [RED] define frontend authentication and authorization behavior` | `4c1e69af036706909fcefbfade41fbb2c0b8caaf` `feat(auth): [GREEN] implement frontend authentication and authorization` |
| Event discovery | `f3f2653e36ff801d2ff696ef291989815fafa3aa` `test(events): [RED] define frontend event discovery behavior` | `2f1a83fb9d83df549128fb586ff99df9e3b1c339` `feat(events): [GREEN] implement frontend event discovery and filtering` |
| Ticket booking | `8b11e80a65cad6991dcfae8225010836f5ee29a6` `test(bookings): [RED] define frontend ticket booking behavior` | `099ea4a66add6f7a6215f136b8724875b977acc6` `feat(bookings): [GREEN] implement frontend ticket booking flow` |
| User dashboard | `70ea9a4a04c14ac591fa4bb248f85260cb3dd197` `test(bookings): [RED] define user dashboard and cancellation behavior` | `336b850904d5910de0faa707f4b0de19a17ac575` `feat(bookings): [GREEN] implement user dashboard and booking cancellation` |
| Admin dashboard | `99d39c461ca334a9866a1dc67b0824a6cf48f1a7` `test(admin): [RED] define admin dashboard and event management behavior` | `822542b448f1d30e2c74d96bb341af1dcdb14d5b` `feat(admin): [GREEN] implement admin dashboard and event management` |
| Corrective routing | `991e2ae4e5181cac8751ab2ac3acb5a9bf6c8b4e` `test(auth): [RED] reproduce trailing-slash login return failures` | `58a213c5fdf7dbbc9fab333d10f6cd33093af235` `fix(auth): [GREEN] support valid trailing-slash login return paths` |

The routing production refactor `5c6796dfddd46202fd908d018606f6f3b5ebf7e9` `refactor(routing): [REFACTOR] simplify mobile navigation focus` simplified mobile menu focus handling after GREEN. The passing regression additions `7466b0cb640e7fac4aeaf8fb2674374db171d91b` `test(api): preserve centralized client safety regressions` and `e8fdd85020832735172e764c8660d9dcd493a9d2` `test(admin): cover event boundaries and inventory recovery` expanded safety and boundary coverage after review. They were tests added to existing working behavior. The layout correction `73eafe2ce6ec7f619041e8e8d5b5088c41ff4938` `fix(ui): prevent booking totals from overlapping adjacent columns` used the browser reproduction above.

## Known limitations

- A full reload restores the tab’s JWT through the authenticated profile endpoint while it is valid. There is no automatic token renewal.
- The admin dashboard uses the existing upcoming-events endpoint.
- Persistent duplicate-purchase prevention across reloads is not implemented. When the outcome of a mutation is uncertain, verify the current booking or inventory state before retrying.
- Frontend verification used mocked API responses. Real frontend–backend integration remains a Phase 7 check.

The [backend verification report](backend-test-report.md) records 495 passing backend tests in a separate run.
