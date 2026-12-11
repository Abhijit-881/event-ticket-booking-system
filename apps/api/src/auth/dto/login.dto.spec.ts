import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { LoginDto } from './login.dto';

describe('LoginDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const valid = { email: 'ada@example.com', password: '  test-password  ' };
  const metadata = { type: 'body', metatype: LoginDto } as const;

  it('accepts valid credentials and preserves the exact password', async () => {
    await expect(pipe.transform(valid, metadata)).resolves.toEqual(valid);
  });

  it.each([
    ['an invalid email', { ...valid, email: 'invalid' }],
    [
      'a malformed Unicode email',
      { ...valid, email: 'a' + String.fromCharCode(0xd800) + '@example.com' },
    ],
    ['a missing email', { password: valid.password }],
    ['a missing password', { email: valid.email }],
    ['an empty password', { ...valid, password: '' }],
    ['a non-string password', { ...valid, password: 123 }],
  ])('rejects %s', async (_description, body) => {
    await expect(pipe.transform(body, metadata)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
