import { Transform } from 'class-transformer';
import {
  IsByteLength,
  IsEmail,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { BCRYPT_MAX_PASSWORD_BYTES } from '../password';

function rejectMalformedUnicode({ value }: { value: unknown }): unknown {
  // The email and byte-length validators throw on unpaired UTF-16 surrogates.
  return typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value)
    ? undefined
    : value;
}

export class CreateUserDto {
  @Transform(rejectMalformedUnicode)
  @IsString()
  @Matches(/\S/, { message: 'name must contain a non-whitespace character' })
  name!: string;

  @Transform(rejectMalformedUnicode)
  @IsEmail()
  email!: string;

  @Transform(rejectMalformedUnicode)
  @IsString()
  @MinLength(8)
  @IsByteLength(0, BCRYPT_MAX_PASSWORD_BYTES, {
    message: `password must be at most ${BCRYPT_MAX_PASSWORD_BYTES} bytes`,
  })
  password!: string;
}
