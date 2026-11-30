import { type CanActivate, Injectable } from '@nestjs/common';

/** What ran for a request, in order: the middleware, guards and interceptors that note it. */
export const ran: string[] = [];

/** A middleware that notes it ran, as `<name> middleware`. */
export const middleware = (name: string) => (_req: unknown, _res: unknown, next: () => void) => {
  ran.push(`${name} middleware`);
  next();
};

/** The guard of the shared router. */
@Injectable()
export class ListedGuard implements CanActivate {
  canActivate() {
    ran.push('listed guard');
    return true;
  }
}
