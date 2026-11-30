import { Injectable, Scope } from '@nestjs/common';

/** Made for each request: an endpoint that injects it is created per request too. */
@Injectable({ scope: Scope.REQUEST })
export class Tenant {}
