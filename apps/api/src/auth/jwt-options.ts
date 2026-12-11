import type { JwtModuleOptions } from '@nestjs/jwt';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const JWT_ALGORITHM = 'HS256';

export function resolveJwtOptions(env: NodeJS.ProcessEnv): JwtModuleOptions {
  const secret = env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret.trim(), 'utf8') < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes');
  }

  const expiry = env.JWT_EXPIRES_IN_SECONDS ?? '';
  const expiresIn = Number(expiry);
  if (
    !Number.isSafeInteger(expiresIn) ||
    expiresIn <= 0 ||
    String(expiresIn) !== expiry
  ) {
    throw new Error('JWT_EXPIRES_IN_SECONDS must be a positive integer');
  }

  return {
    secret,
    signOptions: { algorithm: JWT_ALGORITHM, expiresIn },
    verifyOptions: { algorithms: [JWT_ALGORITHM] },
  };
}

export function loadJwtOptions(): JwtModuleOptions {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  return resolveJwtOptions({
    JWT_SECRET: process.env.JWT_SECRET ?? localEnv.JWT_SECRET,
    JWT_EXPIRES_IN_SECONDS:
      process.env.JWT_EXPIRES_IN_SECONDS ?? localEnv.JWT_EXPIRES_IN_SECONDS,
  });
}
