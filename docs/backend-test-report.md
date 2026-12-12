# Backend verification report

The following records the backend tested at commit `86d5dd8b1bce3a1ec428347aead1c18fca69e981`. Durations are the measured Jest execution times. The results describe the tests run at that commit.

| Suite | Suites passed | Tests passed | Failed | Skipped | Duration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit with coverage | 21 | 190 | 0 | 0 | 36.460 seconds |
| PostgreSQL E2E | 11 | 305 | 0 | 0 | 67.152 seconds |
| Combined | 32 | 495 | 0 | 0 | |

The unit run used `pnpm test:cov --runInBand` with unusable database URLs. The E2E run used `pnpm test:e2e --runInBand --verbose` on the verified local test database. E2E covered user registration and login, JWT and roles, assessment route aliases, event management, booking and cancellation, booking history, seat management, concurrency, transaction rollback, rate limiting, CORS, event dates and timezones, and local admin bootstrap. Both event deletion regressions preserved real booking rows and seat inventory.

## Unit coverage

| Statements | Branches | Functions | Lines |
| ---: | ---: | ---: | ---: |
| 56.29% | 52.57% | 58.71% | 56.08% |

These percentages describe unit test coverage only and exclude E2E execution. Important unit coverage gaps include HTTP startup, CORS, JWT and rate-limit guards, admin bootstrap, and parts of booking history, cancellation, and capacity handling. The E2E results provide separate evidence for those flows.

## Quality and safety checks

| Check | Verified result |
| --- | --- |
| Oxlint | Passed |
| TypeScript type checking | Passed |
| Prisma schema validation | Passed in test mode |
| API production build | Passed |
| Database safety | Preflight verified `event_ticket_booking_test`, PostgreSQL 17.10, `[::1]:5433`, schema `public`. No development database connection. |
| Prisma CLI credential protection | The mocked `DEBUG=prisma:*` failure case verified both output streams after successful identity verification and address pinning. It found no synthetic username, password, original URL or pinned URL. |

## Migration verification

The read-only catalog audit and isolated replay used PostgreSQL 17.10. A fresh database created from `template0` accepted all three committed migrations in this order.

1. `20261211093534_add_user_model`
2. `20261211111951_add_event_model`
3. `20261211135646_add_booking_model`

Prisma reported the fresh schema up to date and valid. The migration ledger had three successful entries, zero pending migrations, and zero failed or unresolved migrations. All checksums matched the committed SQL bytes. No differences were found across the inspected objects, including 29 model columns, 13 constraints, 10 indexes, two enums, the inventory trigger, and its function. The disposable database's name, ownership, and identity were rechecked, all connections were closed, and its removal was verified. The existing test database was only read during the replay comparison.
