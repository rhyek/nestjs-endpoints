import { createParamDecorator, type ExecutionContext, UnauthorizedException } from '@nestjs/common';

/** The `x-tenant` header. */
export const Tenant = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers[
      'x-tenant'
    ],
);

/** The `role` the handler was marked with: what only the endpoint's own handler says. */
export const Role = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    Reflect.getMetadata('role', context.getHandler()) as string | undefined,
);

/** The `x-page` header, as it came: a pipe makes a number of it. */
export const Page = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers[
      'x-page'
    ],
);

/** Refuses a request with an `x-deny` header, as it is read. */
export const Allowed = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { headers } = context
    .switchToHttp()
    .getRequest<{ headers: Record<string, string | undefined> }>();
  if (headers['x-deny']) {
    throw new UnauthorizedException('denied');
  }
  return true;
});
