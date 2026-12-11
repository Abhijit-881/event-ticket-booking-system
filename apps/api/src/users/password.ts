import { compare, hash } from 'bcrypt';

export const BCRYPT_MAX_PASSWORD_BYTES = 72;
const BCRYPT_COST = 12;
const BCRYPT_HASH = /^\$2[ab]\$(\d{2})\$[./A-Za-z0-9]{53}$/;

function isSupportedPassword(password: string): boolean {
  return (
    typeof password === 'string' &&
    password.length > 0 &&
    Buffer.byteLength(password, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES &&
    !/[\uD800-\uDFFF]/u.test(password)
  );
}

export async function hashPassword(password: string): Promise<string> {
  if (!isSupportedPassword(password)) {
    throw new TypeError('Password cannot be represented safely by bcrypt');
  }

  return hash(password, BCRYPT_COST);
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (!isSupportedPassword(password) || typeof storedHash !== 'string') {
    return false;
  }

  const match = BCRYPT_HASH.exec(storedHash);
  if (!match || storedHash.length !== 60) {
    return false;
  }

  // Bound the work factor to the highest cost this application generates.
  const cost = Number(match[1]);
  if (cost < 4 || cost > BCRYPT_COST) {
    return false;
  }

  return compare(password, storedHash);
}
