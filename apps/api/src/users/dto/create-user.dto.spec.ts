import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateUserDto } from './create-user.dto';

describe('CreateUserDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const validUser = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    password: 'valid-password',
  };

  it('accepts valid registration data', async () => {
    await expect(
      pipe.transform(validUser, { type: 'body', metatype: CreateUserDto }),
    ).resolves.toEqual(validUser);
  });

  it.each([
    ['invalid email', { email: 'not-an-email' }],
    [
      'malformed Unicode email',
      { email: 'a' + String.fromCharCode(0xd800) + '@example.com' },
    ],
    ['empty name', { name: '' }],
    ['whitespace-only name', { name: ' \t ' }],
    ['non-string name', { name: 123 }],
    ['malformed Unicode name', { name: 'Ada' + String.fromCharCode(0xd800) }],
    ['password shorter than eight characters', { password: '1234567' }],
    ['password exceeding bcrypt’s byte limit', { password: 'é'.repeat(37) }],
    [
      'malformed Unicode password',
      { password: 'valid-pass' + String.fromCharCode(0xd800) },
    ],
    ['client-provided ADMIN role', { role: 'ADMIN' }],
  ])('rejects %s', async (_description, overrides) => {
    await expect(
      pipe.transform(
        { ...validUser, ...overrides },
        { type: 'body', metatype: CreateUserDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
