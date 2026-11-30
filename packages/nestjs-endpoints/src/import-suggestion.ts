// The lines a startup error prints for a file built with the wrong router: the import of the
// router it belongs to, written as the project writes its relative imports.

import fs from 'node:fs';
import { findPackageJSON } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sourceFileOf } from './compiled-source';
import { failure } from './failure';
import { findUp } from './find-up';
import { stripExtension } from './routing-files';

/**
 * How a project's relative imports name a file: by its own extension where TypeScript lets them
 * name TypeScript files, by the one Node runs it with for Node's resolution, or as a bundler
 * resolves them.
 */
type ImportStyle = 'source' | 'node' | 'bundler';

/**
 * The extension of an import of a file, by the file's extension and the project's style. An ES
 * module or a CommonJS one keeps its extension under a bundler too: TypeScript resolves those
 * only by it.
 */
const IMPORT_EXTENSIONS: Record<string, Record<ImportStyle, string>> = {
  '.ts': { source: '.ts', node: '.js', bundler: '' },
  '.tsx': { source: '.tsx', node: '.js', bundler: '' },
  '.mts': { source: '.mts', node: '.mjs', bundler: '.mjs' },
  '.cts': { source: '.cts', node: '.cjs', bundler: '.cjs' },
  '.js': { source: '.js', node: '.js', bundler: '' },
};

/** Each tsconfig read, by its path. */
const styles = new Map<string, ImportStyle>();

/**
 * How `fromSourceFile` imports `toSourceFile`: the relative path between them, `./` first when it
 * does not go up, with the extension its project's tsconfig asks for, of the kind of module
 * `toSourceFile` is. Both are source files.
 */
export function importSpecifier(fromSourceFile: string, toSourceFile: string): string {
  const from = path.dirname(fromSourceFile);
  const relative = path.relative(from, stripExtension(toSourceFile)).split(path.sep).join('/');
  const prefixed = relative.startsWith('../') ? relative : `./${relative}`;
  const extension = path.extname(toSourceFile);
  // Any other file, an `.mjs` or a `.cjs` one, by its own name.
  return prefixed + (IMPORT_EXTENSIONS[extension]?.[importStyle(from)] ?? extension);
}

/**
 * The lines that build `file` with the router of `routerFile`, as their source files have them:
 * its import, and the call of the router it is built with, `kind`. Both are files the app runs.
 */
export function fixLines(
  kind: 'query' | 'mutation' | 'subrouter',
  file: string,
  routerFile: string,
): string {
  const source = (f: string) => sourceFileOf(f) ?? f;
  return (
    `  import router from '${importSpecifier(source(file), source(routerFile))}';\n\n` +
    `  export default router.${kind}({ ... });`
  );
}

/**
 * The style of relative imports in the project of the files in `dir`, from the nearest
 * `tsconfig.json` above it. Node's when no tsconfig says, or one can't be read: an import Node
 * resolves wherever it runs.
 */
function importStyle(dir: string): ImportStyle {
  const config = findUp(dir, 'tsconfig.json');
  if (!config) {
    return 'node';
  }
  let style = styles.get(config);
  if (style === undefined) {
    try {
      style = styleFor(compilerOptionsOf(config, new Set()));
    } catch {
      style = 'node';
    }
    styles.set(config, style);
  }
  return style;
}

/** The style the merged `compilerOptions` of a tsconfig ask for, their keys in lower case. */
function styleFor(options: Record<string, unknown>): ImportStyle {
  if (
    options.allowimportingtsextensions === true ||
    options.rewriterelativeimportextensions === true
  ) {
    return 'source';
  }
  const lower = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : undefined);
  // With no `moduleResolution`, TypeScript resolves as `module` says: a bundler's way for
  // `preserve`.
  const resolution =
    lower(options.moduleresolution) ??
    (lower(options.module) === 'preserve' ? 'bundler' : undefined);
  return resolution === 'bundler' ? 'bundler' : 'node';
}

/**
 * The `compilerOptions` of a tsconfig, over those of the configs it `extends`, in their order,
 * with each key in lower case, as TypeScript reads them.
 */
function compilerOptionsOf(config: string, seen: Set<string>): Record<string, unknown> {
  if (seen.has(config)) {
    return {};
  }
  seen.add(config);
  const json = parseJsonc(fs.readFileSync(config, 'utf8')) as {
    extends?: string | string[];
    compilerOptions?: Record<string, unknown>;
  };
  const bases = json.extends === undefined ? [] : [json.extends].flat();
  const merged: Record<string, unknown> = {};
  for (const base of bases) {
    Object.assign(merged, compilerOptionsOf(resolveExtends(base, config), seen));
  }
  for (const [key, value] of Object.entries(json.compilerOptions ?? {})) {
    merged[key.toLowerCase()] = value;
  }
  return merged;
}

/** The file a tsconfig's `extends` entry names: a path from the tsconfig, or a package's file. */
function resolveExtends(specifier: string, config: string): string {
  if (specifier.startsWith('.') || path.isAbsolute(specifier)) {
    const file = path.resolve(path.dirname(config), specifier);
    return fs.existsSync(file) || file.endsWith('.json') ? file : `${file}.json`;
  }
  // A package's name, and the path in it to its config, if the entry names one.
  const parts = specifier.split('/');
  const nameLength = specifier.startsWith('@') ? 2 : 1;
  const packageJson = findPackageJSON(parts.slice(0, nameLength).join('/'), pathToFileURL(config));
  if (!packageJson) {
    throw failure(`Cannot resolve ${specifier}`);
  }
  const subpath = parts.slice(nameLength).join('/');
  if (subpath) {
    const file = path.join(path.dirname(packageJson), subpath);
    return fs.existsSync(file) || file.endsWith('.json') ? file : `${file}.json`;
  }
  // The package's own `tsconfig` field names its config, or else it is its `tsconfig.json`.
  const { tsconfig } = JSON.parse(fs.readFileSync(packageJson, 'utf8')) as { tsconfig?: unknown };
  return path.join(
    path.dirname(packageJson),
    typeof tsconfig === 'string' ? tsconfig : 'tsconfig.json',
  );
}

/** JSON with the comments and trailing commas a tsconfig may have. */
function parseJsonc(text: string): unknown {
  let json = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === '"') {
      // A string, as it is, up to its closing quote.
      let end = i + 1;
      while (end < text.length && text[end] !== '"') {
        end += text[end] === '\\' ? 2 : 1;
      }
      json += text.slice(i, end + 1);
      i = end;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') {
        i++;
      }
      json += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else {
      json += char;
    }
  }
  // Outside strings, which the loop above left whole: a comma before a closing bracket.
  return JSON.parse(json.replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (_, s, close) => s ?? close));
}
