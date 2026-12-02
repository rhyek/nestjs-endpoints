import { Injectable } from '@nestjs/common';

/** What the shared router expects its endpoints to be given, which the router listing it provides. */
@Injectable()
export class Tenants {
  nameOf(id: string) {
    return `tenant ${id}`;
  }
}
