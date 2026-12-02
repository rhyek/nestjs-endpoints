import { formOptions } from '@tanstack/react-form';
import { z } from 'zod';
import type { RequestSchema } from './generated/react-query-client';

/**
 * TanStack Form options from a request schema of the generated
 * client: the form's values have the type the schema describes,
 * and the schema checks them before they are sent.
 */
export function schemaFormOptions<T>(
  schema: RequestSchema<T>,
  defaultValues: NoInfer<T>,
) {
  return formOptions({
    defaultValues,
    validators: {
      onChange: z.fromJSONSchema(schema) as z.ZodType<T, T>,
    },
  });
}
