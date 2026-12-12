import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const apiDir = resolve(__dirname, '..');
const fixtureServer = 'postgresql://fixture:synthetic@127.0.0.1';
const testUrl = `${fixtureServer}:5433/event_ticket_booking_test?schema=public`;
const developmentUrl = `${fixtureServer}:5433/event_ticket_booking?schema=public`;
const { setupFiles = [] } = JSON.parse(
  readFileSync(join(__dirname, 'jest-e2e.json'), 'utf8'),
) as { setupFiles?: string[] };

function runAppSetup(
  overrides: NodeJS.ProcessEnv,
  entry: 'direct Jest' | 'workspace script' = 'direct Jest',
) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|PATHEXT|SYSTEMROOT|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PNPM_HOME)$/i.test(
        key,
      ),
    ),
  );
  const options = {
    cwd: apiDir,
    encoding: 'utf8' as const,
    timeout: 35_000,
    env: {
      ...env,
      NODE_ENV: 'test',
      DATABASE_URL: developmentUrl,
      TEST_DATABASE_URL: testUrl,
      ...overrides,
    },
  };
  const args = [
    '--runInBand',
    '--runTestsByPath',
    'test/app.e2e-spec.ts',
    '--setupFiles',
    './helpers/database-safety-probe.ts',
    ...setupFiles,
    '--testNamePattern=uses.the.PostgreSQL.17.test.database',
  ];
  const pnpm =
    process.platform === 'win32'
      ? [process.env.ComSpec ?? 'cmd.exe', '/d', '/c', 'pnpm']
      : ['pnpm'];
  const launch =
    entry === 'direct Jest'
      ? spawnSync(
          process.execPath,
          [
            require.resolve('jest/bin/jest'),
            '--config',
            'test/jest-e2e.json',
            ...args,
          ],
          options,
        )
      : spawnSync(pnpm[0], [...pnpm.slice(1), 'test:e2e', ...args], {
          ...options,
          cwd: resolve(apiDir, '../..'),
        });

  if (launch.error || launch.status !== 1) {
    throw new Error(
      `Database safety probe did not exit with a Jest failure (${launch.error?.name ?? launch.status})`,
    );
  }
  // Classify the cause without including child output or a connection URL in test failures.
  const output = launch.stdout + launch.stderr;
  if (output.includes('DATABASE_SAFETY_PROBE_REACHED_CLIENT_TEST')) {
    return 'constructed test client';
  }
  if (output.includes('DATABASE_SAFETY_PROBE_REACHED_CLIENT_UNVERIFIED')) {
    return 'constructed unverified client';
  }
  if (/NODE_ENV|test environment/i.test(output)) return 'rejected environment';
  if (
    /TEST_DATABASE_URL|test database/i.test(
      output.replace(/uses the PostgreSQL 17 test database/g, ''),
    )
  ) {
    return 'rejected database configuration';
  }
  return 'unrelated Jest failure';
}

describe('test database preflight', () => {
  it('rejects a missing test URL even when a development URL is configured', () => {
    expect(runAppSetup({ TEST_DATABASE_URL: undefined })).toBe(
      'rejected database configuration',
    );
  });

  it.each([
    ['malformed URL', 'not-a-postgresql-url'],
    ['development database', developmentUrl],
    ['wrong database name', `${fixtureServer}:5433/other_test`],
    ['wrong port', `${fixtureServer}:5432/event_ticket_booking_test`],
  ])('rejects %s before Prisma construction via direct Jest', (_, url) => {
    expect(runAppSetup({ TEST_DATABASE_URL: url })).toBe(
      'rejected database configuration',
    );
  });

  it('rejects a development database target via the workspace E2E script', () => {
    expect(
      runAppSetup({ TEST_DATABASE_URL: developmentUrl }, 'workspace script'),
    ).toBe('rejected database configuration');
  });

  it('rejects a non-test NODE_ENV before Prisma can select the development URL', () => {
    expect(runAppSetup({ NODE_ENV: 'development' })).toBe('rejected environment');
  });

  it('lets a valid test URL reach Prisma construction even with a development URL present', () => {
    expect(runAppSetup({})).toBe('constructed test client');
  });
});
