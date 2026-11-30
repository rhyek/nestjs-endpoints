import { router } from '../../../../src/endpoint-router';
import { given } from '../../../../src/injections';

export interface Db {
  query(sql: string): string[];
}

export interface AppUser {
  id: string;
}

// A library's router: it names what it is given, and the router that lists it says how.
export default router({
  baseRoute: 'shared',
  expects: { db: given<Db>(), user: given<AppUser>() },
});
