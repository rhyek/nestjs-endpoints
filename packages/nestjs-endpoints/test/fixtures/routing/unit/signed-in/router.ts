import { type Mock, vi } from 'vitest';
import { decorated } from '../../../../../src/injections';
import root from '../router';

/** The decorator of the `user` this router gives its endpoints on request. */
export const ofRouter: Mock<ParameterDecorator> = vi.fn();

export default root.subrouter({
  context: { injectOnRequest: { user: decorated<'router'>(ofRouter) } },
});
