import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import request from 'supertest';

jest.setTimeout(25_000);

const frontendOrigins = [
  'http://localhost:5173',
  'https://tickets.example.invalid',
];
const loginPath = '/api/auth/login';

function startApi(overrides: NodeJS.ProcessEnv) {
  const unusedDatabase =
    'postgresql://unused:unused@127.0.0.1:5433/event_ticket_booking_test';
  const env = { ...process.env };
  delete env.CORS_ALLOWED_ORIGINS;
  delete env.CORS_ALLOW_CREDENTIALS;
  const child = fork(join(__dirname, '../src/main.ts'), {
    // Keep an evaluator's local .env from supplying omitted CORS settings.
    cwd: __dirname,
    execArgv: [
      '--unhandled-rejections=strict',
      '-r',
      require.resolve('ts-node/register/transpile-only'),
      '-r',
      join(__dirname, 'helpers/cors-bootstrap.ts'),
    ],
    silent: true,
    env: {
      ...env,
      NODE_ENV: 'test',
      PORT: '0',
      DATABASE_URL: unusedDatabase,
      TEST_DATABASE_URL: unusedDatabase,
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
      OBSERVE_APP_KEY: 'YOUR_APP_KEY',
      OBSERVE_APP_SECRET: 'YOUR_APP_SECRET',
      ...overrides,
    },
  });
  let stderr = '';
  child.stdout?.resume();
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk;
  });

  const closed = new Promise<number | null>((resolve) => {
    child.once('close', resolve);
  });
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }

  const started = new Promise<
    | { kind: 'listening'; origin: string }
    | { kind: 'exited'; code: number | null; stderr: string }
  >((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Timed out starting the CORS test API'));
    }, 18_000);
    child.once('message', (port: unknown) => {
      if (typeof port === 'number' && port > 0) {
        clearTimeout(timeout);
        resolve({ kind: 'listening', origin: `http://127.0.0.1:${port}` });
      }
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    void closed.then((code) => {
      clearTimeout(timeout);
      resolve({ kind: 'exited', code, stderr });
    });
  });
  return { started, stop };
}

function preflight(api: string, origin: string) {
  return request(api)
    .options(loginPath)
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type, authorization');
}

function headerItems(value: string | undefined) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .sort();
}

describe('HTTP CORS policy', () => {
  let instance: ReturnType<typeof startApi>;
  let api: string;

  beforeAll(async () => {
    instance = startApi({ CORS_ALLOWED_ORIGINS: frontendOrigins.join(',') });
    const result = await instance.started;
    if (result.kind !== 'listening') {
      throw new Error(
        `The valid CORS test API exited before listening: ${result.stderr}`,
      );
    }
    api = result.origin;
  });

  afterAll(async () => {
    await instance?.stop();
  });

  it.each(frontendOrigins)(
    'allows the exact configured origin %s with credentials off by default',
    async (origin) => {
      const response = await request(api)
        .get('/')
        .set('Origin', origin)
        .expect(200);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers['access-control-allow-credentials']).not.toBe(
        'true',
      );
    },
  );

  it.each(['https://untrusted.example.invalid', 'http://localhost:5174'])(
    'processes a request from %s without granting CORS permission',
    async (origin) => {
      const response = await request(api)
        .get('/')
        .set('Origin', origin)
        .expect(200);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      expect(response.headers['access-control-allow-credentials']).not.toBe(
        'true',
      );
    },
  );

  it('answers an allowed preflight with the exact origin, methods, and headers', async () => {
    const [origin] = frontendOrigins;
    const response = await preflight(api, origin);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.status).toBeGreaterThanOrEqual(200);
    expect(response.status).toBeLessThan(300);
    expect(
      headerItems(
        response.headers['access-control-allow-methods'] as string | undefined,
      ),
    ).toEqual(['delete', 'get', 'options', 'patch', 'post', 'put']);
    expect(
      headerItems(
        response.headers['access-control-allow-headers'] as string | undefined,
      ),
    ).toEqual(['authorization', 'content-type']);
    expect(response.headers['access-control-allow-credentials']).not.toBe(
      'true',
    );
  });

  it('grants no CORS permission for a disallowed preflight', async () => {
    const response = await preflight(api, 'https://untrusted.example.invalid');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('processes a request without Origin normally and sends no wildcard', async () => {
    const response = await request(api).get('/').expect(200);
    expect(response.text).toBe('Hello World!');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('preserves protected-route authentication and public login validation', async () => {
    const [origin] = frontendOrigins;
    await request(api).get('/api/v1/auth/me').set('Origin', origin).expect(401);
    await request(api)
      .post(loginPath)
      .set('Origin', origin)
      .send({})
      .expect(400);
  });
});

describe('CORS startup configuration', () => {
  it.each([
    ['a malformed origin', { CORS_ALLOWED_ORIGINS: 'not-an-origin' }],
    [
      'a URL with a path',
      { CORS_ALLOWED_ORIGINS: 'https://tickets.example.invalid/path' },
    ],
    ['an omitted production allowlist', { NODE_ENV: 'production' }],
    [
      'a wildcard in an allowlist',
      { CORS_ALLOWED_ORIGINS: '*,https://tickets.example.invalid' },
    ],
    [
      'a wildcard with credentials enabled',
      { CORS_ALLOWED_ORIGINS: '*', CORS_ALLOW_CREDENTIALS: 'true' },
    ],
    [
      'an invalid credentials flag',
      {
        CORS_ALLOWED_ORIGINS: frontendOrigins[0],
        CORS_ALLOW_CREDENTIALS: 'yes',
      },
    ],
  ] as const)('rejects %s before the API listens', async (_label, config) => {
    const instance = startApi(config);
    try {
      const result = await instance.started;
      expect(result.kind).toBe('exited');
      if (result.kind === 'exited') {
        expect(result.code).not.toBe(0);
        expect(result.stderr).toMatch(/CORS/i);
      }
    } finally {
      await instance.stop();
    }
  });
});

describe('CORS startup rejects origins malformed before normalization', () => {
  it.each([
    ['a fullwidth asterisk (U+FF0A)', 'https://\uFF0A.example.invalid'],
    [
      'a trailing control character (U+0001)',
      'https://tickets.example.invalid\u0001',
    ],
  ] as const)(
    'rejects %s before the production API listens',
    async (_label, origin) => {
      const instance = startApi({
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: origin,
      });
      try {
        const result = await instance.started;
        expect(result.kind).toBe('exited');
        if (result.kind === 'exited') {
          expect(result.code).not.toBe(0);
          expect(/CORS_ALLOWED_ORIGINS/i.test(result.stderr)).toBe(true);
        }
      } finally {
        await instance.stop();
      }
    },
  );
});
