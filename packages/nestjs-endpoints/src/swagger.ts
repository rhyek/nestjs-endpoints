import { findPackageJSON } from 'node:module';
import type { SwaggerSchema } from './swagger-schemas';

/**
 * `@nestjs/swagger`, or `undefined` in an app that hasn't installed it. Only a package that
 * can't be found counts as not installed: one that is found and fails to load throws here.
 *
 * Whether it is installed is asked of the file system, not of `import.meta.resolve()` or a
 * failed `import()`: those go through the app's module loader, and a loader may report a
 * missing package with an error of its own that names no cause.
 */
async function loadSwagger() {
  try {
    if (!findPackageJSON('@nestjs/swagger', import.meta.url)) {
      return undefined;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND') {
      return undefined;
    }
    throw error;
  }
  return import('@nestjs/swagger');
}

// Awaited as this module loads, so that the decorators below exist by the time an endpoint
// is defined.
const swagger = await loadSwagger();

// The decorators that describe an endpoint to `@nestjs/swagger`, for an app that builds an
// OpenAPI document with it. In an app without it there is no document, and they do nothing.
//
// They are typed here, by what the package gives them, so that the package's declarations
// don't name a peer a project may not have installed. Each schema is given as a
// `standardSchema`, which `@nestjs/swagger` takes on all four of the decorators that take a
// schema, though only `ApiResponse`'s options type says so.
const nothing = () => () => {};
type Decorator<Options> = (options: Options) => MethodDecorator;
type Documented = { standardSchema: SwaggerSchema };
type Parameter = Documented & { name: string; required: boolean; description?: string };

export const ApiOperation = (swagger?.ApiOperation ?? nothing) as Decorator<{
  operationId: string;
  tags: string[];
  summary: string;
  description?: string;
}>;
export const ApiExtension = (swagger?.ApiExtension ?? nothing) as (
  key: `x-${string}`,
  value: unknown,
) => MethodDecorator;
export const ApiBody = (swagger?.ApiBody ?? nothing) as Decorator<
  Documented & { description?: string; required: boolean }
>;
export const ApiParam = (swagger?.ApiParam ?? nothing) as Decorator<Parameter>;
export const ApiQuery = (swagger?.ApiQuery ?? nothing) as Decorator<
  Parameter & { style?: 'deepObject'; explode?: boolean }
>;
/**
 * A header parameter, added as `ApiQuery` adds a search parameter. `ApiHeader` takes no
 * `standardSchema`, and puts a `type: 'string'` under the schema it is given, which a schema
 * with no `type` of its own, such as a nullable or a union, would then contradict.
 */
export const ApiHeader: Decorator<Parameter> = swagger
  ? ({ name, ...parameter }) =>
      (_target, _key, descriptor) => {
        const { API_PARAMETERS } = swagger.DECORATORS;
        const method = descriptor.value as object;
        const parameters: unknown[] = Reflect.getMetadata(API_PARAMETERS, method) ?? [];
        Reflect.defineMetadata(
          API_PARAMETERS,
          [...parameters, { name, in: 'header', ...parameter }],
          method,
        );
        return descriptor;
      }
  : nothing;
export const ApiResponse = (swagger?.ApiResponse ?? nothing) as Decorator<
  Partial<Documented> & { status: number; description?: string }
>;
