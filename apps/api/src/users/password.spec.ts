import { getRounds, hash } from 'bcrypt';
import { hashPassword, verifyPassword } from './password';

describe('bcrypt password handling', () => {
  const password = '  café-password  ';
  let storedHash: string;

  beforeAll(async () => {
    storedHash = await hashPassword(password);
  });

  it('generates a fresh salt for each hash at cost 12', async () => {
    const secondHash = await hashPassword(password);

    expect(storedHash).not.toContain(password);
    expect(secondHash).not.toBe(storedHash);
    expect(getRounds(storedHash)).toBe(12);
    expect(getRounds(secondHash)).toBe(12);
    await expect(verifyPassword(password, secondHash)).resolves.toBe(true);
  });

  it('verifies the exact password and rejects incorrect or trimmed values', async () => {
    await expect(verifyPassword(password, storedHash)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', storedHash)).resolves.toBe(
      false,
    );
    await expect(verifyPassword(password.trim(), storedHash)).resolves.toBe(
      false,
    );
  });

  it('can verify an existing bcrypt hash with a lower cost', async () => {
    const lowerCostHash = await hash(password, 4);

    await expect(verifyPassword(password, lowerCostHash)).resolves.toBe(true);
  });

  it('accepts exactly 72 UTF-8 bytes and rejects a longer password with the same bcrypt prefix', async () => {
    const boundaryPassword = 'é'.repeat(36);
    const boundaryHash = await hashPassword(boundaryPassword);

    await expect(verifyPassword(boundaryPassword, boundaryHash)).resolves.toBe(
      true,
    );
    await expect(
      verifyPassword(boundaryPassword + 'x', boundaryHash),
    ).resolves.toBe(false);
  });

  it.each(['', 'é'.repeat(37), 'password' + String.fromCharCode(0xd800)])(
    'rejects unsupported input during hashing and verification',
    async (candidate) => {
      await expect(hashPassword(candidate)).rejects.toBeInstanceOf(TypeError);
      await expect(verifyPassword(candidate, storedHash)).resolves.toBe(false);
    },
  );

  it('rejects plaintext, malformed hashes, and unsupported cost factors', async () => {
    for (const invalidHash of [
      password,
      storedHash.slice(0, -1),
      storedHash.replace('$12$', '$31$'),
    ]) {
      await expect(verifyPassword(password, invalidHash)).resolves.toBe(false);
    }
  });
});
