import {
  Body,
  Cookies,
  Headers,
  HostParam,
  Ip,
  Param,
  ParseIntPipe,
  Query,
  RawBody,
  Req,
  Session,
  SignedCookies,
  UploadedFile,
  UploadedFiles,
} from '@nestjs/common';
import { decorated, router } from 'nestjs-endpoints';
import { functioned } from './seen';
import { ending, Later, Named, Own, Where } from './values';

// Gives its endpoints one request value of each kind NestJS has a decorator for, and of each
// kind of decorator an app writes. Its async interceptor notes what it is given of them, for
// a spec to set beside what the endpoint's handler is given.
export default router({
  baseRoute: 'parity',
  context: {
    injectOnRequest: {
      request: decorated<unknown>(Req()),
      header: decorated<string | undefined>(Headers('x-id')),
      headers: decorated<Record<string, unknown>>(Headers()),
      search: decorated<string | undefined>(Query('id')),
      searches: decorated<Record<string, unknown>>(Query()),
      segment: decorated<string>(Param('parityId')),
      number: decorated<number>(Param('parityId', new ParseIntPipe())),
      name: decorated<string | undefined>(Body('name')),
      ip: decorated<string>(Ip()),
      hosts: decorated<unknown>(HostParam()),
      session: decorated<unknown>(Session()),
      own: decorated<string | undefined>(Own()),
      named: decorated<string | undefined>(Named('x-id')),
      later: decorated<string | undefined>(Later()),
      where: decorated<string>(Where()),
      // A pipe of its own, which runs after the app's: what it ends is what that one made.
      ended: decorated<string | undefined>(Own(ending)),
      // An entry that is no pipe, as `condition && new Pipe()` leaves one: NestJS skips it.
      unpiped: decorated<string | undefined>(Query('id', null as never)),
      // The parts of a request that are there only where something provides them.
      rawBody: decorated<unknown>(RawBody()),
      file: decorated<unknown>(UploadedFile()),
      files: decorated<unknown>(UploadedFiles()),
      cookies: decorated<Record<string, string>>(Cookies()),
      cookie: decorated<string | undefined>(Cookies('id')),
      signedCookies: decorated<unknown>(SignedCookies()),
    },
  },
  interceptors: [
    async ({ context, next }) => {
      const given = { ...context };
      await next();
      // After the rest of the request: what it was given is still its own request's.
      functioned.push({
        ...given,
        same: Object.keys(given).every(
          (k) => context[k as keyof typeof context] === given[k as keyof typeof given],
        ),
      });
    },
  ],
});
