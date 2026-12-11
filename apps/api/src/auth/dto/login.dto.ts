import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { rejectMalformedUnicode } from '../../common/validation/reject-malformed-unicode';

export class LoginDto {
  @Transform(rejectMalformedUnicode)
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}
