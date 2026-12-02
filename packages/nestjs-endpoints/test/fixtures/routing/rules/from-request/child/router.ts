import { Req } from '@nestjs/common';
import { decorated } from '../../../../../../src/injections';
import parent from '../router';

export default parent.subrouter({
  context: {
    injectOnRequest: { tenant: decorated<{ url: string }>(Req()) },
  },
});
