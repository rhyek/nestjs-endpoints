import { router } from '../../../../../src/endpoint-router';

/** What its `properties` and its hook saw. */
export const seen: unknown[] = [];

export default router({
  methods: {
    label() {
      return `router ${this.count}`;
    },
  },
  properties() {
    seen.push(this);
    // The function makes the properties: it has no instance.
    expectTypeOf(this).toEqualTypeOf<void>();
    return {
      count: 1,
      get name() {
        return this.label();
      },
      set name(value: string) {
        this.count = value.length;
      },
    };
  },
  lifecycle: {
    onModuleInit() {
      seen.push(this.name);
      this.name = 'four';
      seen.push(this.name);
    },
  },
});
