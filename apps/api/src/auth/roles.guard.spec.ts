import { UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Role } from '@prisma/client';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';

@Roles(Role.ADMIN)
class AdminController {
  adminOnly(this: void) {}

  @Roles(Role.ADMIN, Role.USER)
  shared(this: void) {}
}

class UnrestrictedController {
  handler(this: void) {}
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  function context(
    controller: typeof AdminController | typeof UnrestrictedController,
    handler: () => void,
    role?: Role,
  ) {
    return new ExecutionContextHost(
      [role ? { user: { role } } : {}],
      controller,
      handler,
    );
  }

  it('allows ADMIN on an admin-only handler', () => {
    expect(
      guard.canActivate(
        context(
          AdminController,
          AdminController.prototype.adminOnly,
          Role.ADMIN,
        ),
      ),
    ).toBe(true);
  });

  it('denies USER on an admin-only handler', () => {
    expect(
      guard.canActivate(
        context(
          AdminController,
          AdminController.prototype.adminOnly,
          Role.USER,
        ),
      ),
    ).toBe(false);
  });

  it.each([Role.ADMIN, Role.USER])(
    'allows %s when handler metadata permits both roles',
    (role) => {
      expect(
        guard.canActivate(
          context(AdminController, AdminController.prototype.shared, role),
        ),
      ).toBe(true);
    },
  );

  it('returns unauthorized for a role-protected handler without a user', () => {
    expect(() =>
      guard.canActivate(
        context(AdminController, AdminController.prototype.adminOnly),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('leaves routes without role metadata to authentication', () => {
    expect(
      guard.canActivate(
        context(
          UnrestrictedController,
          UnrestrictedController.prototype.handler,
        ),
      ),
    ).toBe(true);
  });
});
