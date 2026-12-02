import { z } from 'zod';

/** A schema both endpoints of the crate router share, by its id. */
export const size = z
  .object({ cm: z.number(), unit: z.string().default('cm') })
  .meta({ id: 'CrateSize' });
