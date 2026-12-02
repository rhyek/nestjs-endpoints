import { Injectable, Scope } from '@nestjs/common';

@Injectable()
export class BooksService {
  readonly name = 'books';
}

/** What the `$ledgerId` router gives under the key the ledger router gives `BooksService`. */
@Injectable()
export class OtherBooksService {
  static made = 0;
  readonly name = 'other books';
  /** Which of the instances made it is. */
  readonly number = ++OtherBooksService.made;
}

/** Made for each request: it counts how many were. */
@Injectable({ scope: Scope.REQUEST })
export class Visit {
  static made = 0;
  readonly number = ++Visit.made;
}
