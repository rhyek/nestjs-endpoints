import { Inject } from '@nestjs/common';
import { router } from '../../../../../src/endpoint-router';
import { decorated } from '../../../../../src/injections';

/** What its hook saw. */
export const seen: unknown[] = [];

export default router({
  providers: [{ provide: 'CONFIG', useValue: { region: 'eu' } }],
  inject: { config: decorated<{ region: string }>(Inject('CONFIG')) },
  lifecycle: {
    onModuleInit() {
      expectTypeOf(this.config).toEqualTypeOf<{ region: string }>();
      seen.push(this.config.region);
    },
  },
});
