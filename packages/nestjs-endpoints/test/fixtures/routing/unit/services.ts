import { Injectable } from '@nestjs/common';

// What the routers of this folder inject, and the specs provide.

export class Service {}

@Injectable()
export class Users {
  find(id: number) {
    return { id, name: `user ${id}` };
  }
}

@Injectable()
export class Clock {
  now() {
    return 7;
  }
}
