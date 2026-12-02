// The routes a controller has, as NestJS reads its decorators, and the paths a router's
// middleware is registered for: its base path and every URL under it, under the versions its
// routes have.

import {
  RequestMethod,
  VERSION_NEUTRAL,
  VersioningType,
  type Type,
  type VersioningOptions,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA, VERSION_METADATA } from '@nestjs/common/constants';
import { MetadataScanner } from '@nestjs/core';
import { joinRoute } from './url-segments';

type Version = string | typeof VERSION_NEUTRAL | (string | typeof VERSION_NEUTRAL)[];

/** A route an app serves: a pattern, without the app's prefix or version. */
export type Route = { path: string; method: RequestMethod; version?: Version };

const segmentsOf = (path: string) => path.split('/').filter(Boolean);

/**
 * The pattern of a router's base path and of every URL under it: `venues{/*path}` is
 * `/venues` and `/venues/…`. The wildcard is named, as path-to-regexp 8 has it.
 */
export function underPattern(basePath: string): string {
  const base = joinRoute(basePath);
  return base ? `${base}{/*path}` : '{*path}';
}

/** Whether `basePath` is `above` or under it, segment by segment. */
export function isUnder(basePath: string, above: string): boolean {
  const [segments, over] = [segmentsOf(basePath), segmentsOf(above)];
  return over.every((segment, i) => segments[i] === segment);
}

/**
 * The versions an app serves a route without one under, as NestJS has them: with versions in
 * its URLs and a default version, that one and none.
 */
export function unversionedVersion(versioning: VersioningOptions | undefined): Version | undefined {
  if (versioning?.type !== VersioningType.URI || !versioning.defaultVersion) {
    return undefined;
  }
  return [
    VERSION_NEUTRAL,
    ...([versioning.defaultVersion].flat() as Exclude<Version, unknown[]>[]),
  ];
}

/** The routes a controller has, as NestJS reads its decorators. */
export function routesOf(cls: Type): Route[] {
  const pathsOf = (target: object): string[] => {
    const paths =
      (Reflect.getMetadata(PATH_METADATA, target) as string | string[] | undefined) ?? '/';
    return Array.isArray(paths) ? paths : [paths];
  };
  if (!Reflect.hasOwnMetadata(PATH_METADATA, cls)) {
    return [];
  }
  const own = Reflect.getMetadata(VERSION_METADATA, cls) as Version | undefined;
  const prototype = cls.prototype as Record<string, object>;
  // Its methods as NestJS lists them, the nearest of each name: an accessor is none, and is
  // not read. A scanner of its own, as one keeps what it read of a prototype, and an
  // endpoint's gains its handler as the endpoint is set up.
  const names = new MetadataScanner().getAllMethodNames(prototype);
  return names.flatMap((name) => {
    const handler = prototype[name]!;
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
    if (method === undefined) {
      return [];
    }
    const version = (Reflect.getMetadata(VERSION_METADATA, handler) as Version | undefined) ?? own;
    return pathsOf(cls).flatMap((path) =>
      pathsOf(handler).map((handlerPath) => ({
        path: joinRoute(path, handlerPath),
        method,
        version,
      })),
    );
  });
}
