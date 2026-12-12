import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseEnv } from 'node:util';

export const AuthRateLimit = Reflector.createDecorator<'login' | 'register'>();

function readPositiveInteger(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
) {
  const value = env[key] ?? String(fallback);
  const parsed = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(parsed)) {
    throw new Error(`${key} must be a positive safe integer`);
  }
  return parsed;
}

function loadPolicies() {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  const env = { ...localEnv, ...process.env };
  const windowKey = 'AUTH_RATE_LIMIT_WINDOW_SECONDS';
  const windowMs = readPositiveInteger(env, windowKey, 60) * 1000;
  if (!Number.isSafeInteger(Date.now() + windowMs)) {
    throw new Error(`${windowKey} is too large`);
  }
  return {
    windowMs,
    login: readPositiveInteger(env, 'AUTH_LOGIN_RATE_LIMIT', 5),
    register: readPositiveInteger(env, 'AUTH_REGISTER_RATE_LIMIT', 3),
  };
}

type ClientWindow = { count: number; expiresAt: number };

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly policies = loadPolicies();
  private readonly windows = {
    login: new Map<string, ClientWindow>(),
    register: new Map<string, ClientWindow>(),
  };
  private pruneAfter = 0;

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const operation = this.reflector.get(AuthRateLimit, context.getHandler());
    if (!operation) return true;

    const http = context.switchToHttp();
    const { socket } = http.getRequest<IncomingMessage>();
    // This API has no trusted proxy configuration. Use only the direct peer.
    const client =
      socket.remoteAddress?.replace(/^::ffff:(?=\d)/, '') ?? 'unknown';
    const now = Date.now();
    this.pruneExpiredWindows(now);
    const windows = this.windows[operation];
    const window = windows.get(client);
    if (!window || window.expiresAt <= now) {
      windows.set(client, {
        count: 1,
        expiresAt: now + this.policies.windowMs,
      });
      return true;
    }
    if (window.count >= this.policies[operation]) {
      http
        .getResponse<ServerResponse>()
        .setHeader('Retry-After', Math.ceil((window.expiresAt - now) / 1000));
      throw new HttpException(
        'Too many requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Check and reserve the slot synchronously, before validation or bcrypt.
    window.count += 1;
    return true;
  }

  private pruneExpiredWindows(now: number) {
    if (now < this.pruneAfter) return;
    this.pruneAfter = now + this.policies.windowMs;
    for (const windows of Object.values(this.windows)) {
      for (const [client, window] of windows) {
        if (window.expiresAt <= now) windows.delete(client);
      }
    }
  }
}
