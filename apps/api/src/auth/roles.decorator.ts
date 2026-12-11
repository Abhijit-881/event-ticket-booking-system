import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';

export const requiredRoles = Reflector.createDecorator<readonly Role[]>();
export const Roles = (role: Role, ...additionalRoles: Role[]) =>
  requiredRoles([role, ...additionalRoles]);
