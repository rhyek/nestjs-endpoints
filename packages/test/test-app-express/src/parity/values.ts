import { createParamDecorator, type ExecutionContext, type PipeTransform } from '@nestjs/common';

const headerOf = (context: ExecutionContext, name: string) =>
  context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers[
    name
  ];

/** The `x-id` header, read by a decorator of the app's own. */
export const Own = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  headerOf(context, 'x-id'),
);

/** The header its data names. */
export const Named = createParamDecorator((name: string, context: ExecutionContext) =>
  headerOf(context, name),
);

/** The `x-id` header, a moment later. */
export const Later = createParamDecorator(async (_data: unknown, context: ExecutionContext) => {
  await new Promise((resolve) => setTimeout(resolve, 2));
  return headerOf(context, 'x-id');
});

/** A pipe a decorator is given: it ends what it is given with `!`. */
export const ending: PipeTransform = {
  transform: (value: unknown) => (typeof value === 'string' ? `${value}!` : value),
};

/** Where the request is for: the endpoint's class and its handler, as NestJS names them. */
export const Where = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    `${context.getClass().name}.${context.getHandler().name}`,
);
