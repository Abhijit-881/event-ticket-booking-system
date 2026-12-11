import { resolveJwtOptions } from './jwt-options';

describe('JWT configuration', () => {
  const env = {
    JWT_SECRET: 'test-secret-32-characters-or-longer',
    JWT_EXPIRES_IN_SECONDS: '900',
  };

  it('uses a numeric expiry in seconds and explicitly selects HS256', () => {
    expect(resolveJwtOptions(env)).toEqual({
      secret: env.JWT_SECRET,
      signOptions: { algorithm: 'HS256', expiresIn: 900 },
      verifyOptions: { algorithms: ['HS256'] },
    });
  });

  it.each([undefined, '', 'short-secret', ' '.repeat(32)])(
    'rejects missing or weak signing secrets',
    (JWT_SECRET) => {
      expect(() => resolveJwtOptions({ ...env, JWT_SECRET })).toThrow(
        'JWT_SECRET',
      );
    },
  );

  it.each([undefined, '', '0', '-60', '1.5', '15m', '1e3', '9007199254740992'])(
    'rejects invalid expiry settings',
    (JWT_EXPIRES_IN_SECONDS) => {
      expect(() =>
        resolveJwtOptions({ ...env, JWT_EXPIRES_IN_SECONDS }),
      ).toThrow('JWT_EXPIRES_IN_SECONDS');
    },
  );
});
