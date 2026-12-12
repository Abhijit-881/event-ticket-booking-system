import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const apiDir = resolve(__dirname, '..');
const migrationProbe = join(__dirname, 'helpers', 'prisma-migration-probe.cjs');
const username = 'identity_probe_fixture_user';
const password = 'identity_probe_fixture_password';
const testUrl = `postgresql://${username}:${password}@localhost:5433/event_ticket_booking_test?schema=public&connection_limit=4`;
const secret = 'identity_probe_query_secret';

function probe(
  command: string,
  args: string[],
  cwd: string,
  overrides: NodeJS.ProcessEnv = {},
) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|PATHEXT|SYSTEMROOT|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PNPM_HOME)$/i.test(
        key,
      ),
    ),
  );
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 35_000,
    env: {
      ...inherited,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: testUrl,
      DATABASE_URL: 'unusable-development-url',
      ...overrides,
    },
  });
  if (result.error || result.status === null) {
    throw new Error(
      `Database entrypoint probe could not complete (${result.error?.name ?? result.signal})`,
    );
  }
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function summarize(result: ReturnType<typeof probe>) {
  // Never include complete subprocess output or connection strings in assertions.
  const output = result.stdout + result.stderr;
  return {
    status: result.status,
    events: [...output.matchAll(/^IDENTITY_PROBE_(\w+)\s*$/gm)].map(
      ([, event]) => event,
    ),
    sanitized: [testUrl, username, password, secret].every(
      (value) => !output.includes(value),
    ),
    configurationRejected: /TEST_DATABASE_URL must target/.test(output),
  };
}

function deploy(testDatabaseUrl = testUrl, failStartup = false) {
  const args = ['--filter', 'api', 'exec', 'prisma', 'migrate', 'deploy'];
  const command =
    process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'pnpm';
  const commandArgs =
    process.platform === 'win32' ? ['/d', '/c', 'pnpm', ...args] : args;
  return probe(command, commandArgs, resolve(apiDir, '../..'), {
    TEST_DATABASE_URL: testDatabaseUrl,
    // Point Prisma away from the real binary even if the preload fails to intercept it.
    PRISMA_SCHEMA_ENGINE_BINARY: migrationProbe,
    NODE_OPTIONS: `--require "${migrationProbe.replaceAll('\\', '/')}"`,
    CHECKPOINT_DISABLE: '1',
    ...(failStartup
      ? { DEBUG: 'prisma:*', PRISMA_PROBE_FAIL_STARTUP: '1' }
      : {}),
  });
}

it('aborts the main E2E setup before the event-reader write on an identity mismatch', () => {
  const { setupFiles = [] } = JSON.parse(
    readFileSync(join(__dirname, 'jest-e2e.json'), 'utf8'),
  ) as { setupFiles?: string[] };
  const result = probe(
    process.execPath,
    [
      require.resolve('jest/bin/jest'),
      '--config',
      'test/jest-e2e.json',
      '--runInBand',
      '--runTestsByPath',
      'test/app.e2e-spec.ts',
      '--setupFiles',
      './helpers/connected-database-e2e-probe.ts',
      ...setupFiles,
      '--testNamePattern=uses.the.PostgreSQL.17.test.database',
    ],
    apiDir,
  );
  const { status, events, sanitized } = summarize(result);
  expect({ status, events, sanitized }).toEqual({
    status: 1,
    events: ['CONNECT', 'QUERY', 'DISCONNECT'],
    sanitized: true,
  });
});

it('rejects an invalid test URL before the Prisma deploy engine runs', () => {
  expect(summarize(deploy(`${testUrl}&token=${secret}`))).toEqual({
    status: 1,
    events: [],
    sanitized: true,
    configurationRejected: true,
  });
});

it('aborts the documented Prisma deploy command before any mutation on an identity mismatch', () => {
  const { status, events, sanitized, configurationRejected } =
    summarize(deploy());
  const identityChecked = events.includes('QUERY');
  const mutationRequested = events.includes('MUTATION');
  expect({
    status,
    identityChecked,
    mutationRequested,
    sanitized,
    configurationRejected,
  }).toEqual({
    status: 1,
    identityChecked: true,
    mutationRequested: false,
    sanitized: true,
    configurationRejected: false,
  });
});

it('keeps Prisma debug output free of credentials after verified identity and engine startup failure', () => {
  const result = deploy(testUrl, true);
  const { status, events } = summarize(result);
  expect({ status, events }).toEqual({
    status: 1,
    events: [
      'CONNECT',
      'QUERY',
      'DISCONNECT',
      'ENGINE_PINNED',
      'ENGINE_STARTUP_FAILURE',
    ],
  });
  expect(
    (result.stdout + result.stderr).includes(
      'Synthetic schema-engine startup failure',
    ),
  ).toBe(true);

  const pinnedUrl = new URL(testUrl);
  pinnedUrl.hostname = '[::1]';
  const disclosure = (output: string) => ({
    username: output.includes(username),
    password: output.includes(password),
    originalUrl: output.includes(testUrl),
    pinnedUrl: output.includes(pinnedUrl.href),
  });
  const noDisclosure = {
    username: false,
    password: false,
    originalUrl: false,
    pinnedUrl: false,
  };
  expect({
    stdout: disclosure(result.stdout),
    stderr: disclosure(result.stderr),
  }).toEqual({
    stdout: noDisclosure,
    stderr: noDisclosure,
  });
});
