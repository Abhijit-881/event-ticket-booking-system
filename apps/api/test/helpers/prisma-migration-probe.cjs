const childProcess = require('node:child_process');
const Module = require('node:module');
const { basename, resolve } = require('node:path');
const readline = require('node:readline');

if (process.argv[2] === '--probe-schema-engine') {
  // This process implements the schema engine transport without a database.
  if (process.argv[3] !== 'can-connect-to-database') {
    const requests = readline.createInterface({ input: process.stdin });
    requests.on('line', (line) => {
      const { id, method } = JSON.parse(line);
      if (method === 'applyMigrations') {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: '2.0', id, result: { appliedMigrationNames: [] } })}\n`,
        );
      } else {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unexpected schema engine operation' } })}\n`,
        );
      }
    });
  }
} else if (
  process.argv[1]?.replaceAll('\\', '/').endsWith('/prisma/build/index.js')
) {
  const failStartup = process.env.PRISMA_PROBE_FAIL_STARTUP === '1';
  const spawn = childProcess.spawn;
  childProcess.spawn = (file, args, options) => {
    const direct = resolve(file) === __filename;
    const shellCommand = args.at(-1)?.replaceAll('^', '') ?? '';
    const wrapped =
      process.platform === 'win32' &&
      basename(file).toLowerCase() === 'cmd.exe' &&
      args.includes('/c') &&
      shellCommand.includes(__filename);
    if (!direct && !wrapped)
      throw new Error('Unexpected child process in migration probe');
    const command = wrapped
      ? shellCommand.includes('can-connect-to-database')
        ? 'can-connect-to-database'
        : 'unexpected'
      : args[0] === 'cli'
        ? args.at(-1)
        : 'rpc';
    if (command !== 'can-connect-to-database' && command !== 'rpc') {
      process.stdout.write('IDENTITY_PROBE_MUTATION\n');
      throw new Error('Probe blocked a database mutation');
    }
    if (command === 'can-connect-to-database') {
      if (failStartup) {
        const pinnedUrl = new URL(process.env.TEST_DATABASE_URL);
        pinnedUrl.hostname = '[::1]';
        const pinned = wrapped
          ? shellCommand.includes(pinnedUrl.href)
          : args[args.indexOf('--datasource') + 1] === pinnedUrl.href;
        if (pinned) process.stdout.write('IDENTITY_PROBE_ENGINE_PINNED\n');
        process.stdout.write('IDENTITY_PROBE_ENGINE_STARTUP_FAILURE\n');
        throw new Error('Synthetic schema-engine startup failure');
      }
      process.stdout.write('IDENTITY_PROBE_ENGINE_CONNECT\n');
    }
    const engine = spawn(
      process.execPath,
      [__filename, '--probe-schema-engine', command],
      {
        ...options,
        shell: false,
        windowsVerbatimArguments: false,
        env: { ...options.env, NODE_OPTIONS: undefined },
      },
    );
    if (command === 'rpc') {
      const write = engine.stdin.write.bind(engine.stdin);
      engine.stdin.write = (chunk, ...options) => {
        if (JSON.parse(String(chunk)).method === 'applyMigrations') {
          process.stdout.write('IDENTITY_PROBE_MUTATION\n');
        }
        return write(chunk, ...options);
      };
    }
    return engine;
  };

  const load = Module._load;
  Module._load = function loadWithPrismaProbe(id, ...args) {
    if (id !== '@prisma/client') return load.call(this, id, ...args);
    return {
      PrismaClient: class {
        async $connect() {
          process.stdout.write('IDENTITY_PROBE_CONNECT\n');
        }
        async $queryRaw() {
          process.stdout.write('IDENTITY_PROBE_QUERY\n');
          return [
            {
              database: failStartup
                ? 'event_ticket_booking_test'
                : 'event_ticket_booking',
              port: 5433,
              schema: 'public',
              address: failStartup ? '::1' : '127.0.0.1',
            },
          ];
        }
        async $disconnect() {
          process.stdout.write('IDENTITY_PROBE_DISCONNECT\n');
        }
      },
    };
  };
}
