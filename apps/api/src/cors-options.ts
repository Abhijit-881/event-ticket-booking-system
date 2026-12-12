import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const invalidOriginMessage =
  'CORS_ALLOWED_ORIGINS must list explicit HTTP or HTTPS origins';

function parseOrigin(value: string): string {
  // Check the original token before trimming or parsing can hide invalid input.
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) {
      throw new Error(invalidOriginMessage);
    }
  }
  if (value.normalize('NFKC').includes('*')) {
    throw new Error(invalidOriginMessage);
  }

  const origin = value.trim();
  // Accept only scheme and authority. URL parsing alone can normalize path
  // segments, escaped characters, or empty credentials out of the input.
  if (!/^https?:\/\/[^/?#@\\%\s]+$/i.test(origin) || origin.endsWith(':')) {
    throw new Error(invalidOriginMessage);
  }

  const url = URL.parse(origin);
  if (!url?.hostname || url.hostname.includes('*')) {
    throw new Error(invalidOriginMessage);
  }
  return url.origin;
}

export function resolveCorsOptions(env: NodeJS.ProcessEnv): CorsOptions {
  const credentials = env.CORS_ALLOW_CREDENTIALS ?? 'false';
  if (credentials !== 'true' && credentials !== 'false') {
    throw new Error('CORS_ALLOW_CREDENTIALS must be true or false');
  }

  const configured = env.CORS_ALLOWED_ORIGINS;
  if (configured === undefined && env.NODE_ENV === 'production') {
    throw new Error('CORS_ALLOWED_ORIGINS is required in production');
  }
  const allowedOrigins = new Set(configured?.split(',').map(parseOrigin));

  return {
    origin: (origin, callback) =>
      callback(null, origin !== undefined && allowedOrigins.has(origin)),
    credentials: credentials === 'true',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

export function loadCorsOptions(): CorsOptions {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  return resolveCorsOptions({ ...localEnv, ...process.env });
}
