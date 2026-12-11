import { Transform } from 'class-transformer';
import {
  IsByteLength,
  IsEmail,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { rejectMalformedUnicode } from '../../common/validation/reject-malformed-unicode';
import { BCRYPT_MAX_PASSWORD_BYTES } from '../password';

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
