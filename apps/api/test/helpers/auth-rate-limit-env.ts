import { basename } from 'node:path';

// Functional suites reuse one loopback client for many independent test cases.
// The dedicated rate-limit suite exercises the application's default budgets.
if (basename(expect.getState().testPath ?? '') !== 'auth-rate-limit.e2e-spec.ts') {
  process.env.AUTH_LOGIN_RATE_LIMIT ??= '100';
  process.env.AUTH_REGISTER_RATE_LIMIT ??= '100';
}
