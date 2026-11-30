import callsites from 'callsites';
import { callsiteFileToPath } from './callsite';
import { failure } from './failure';
import { objectParameters, type ObjectSchemaLike } from './object-parameters';

export const ApiQueries = <T extends ObjectSchemaLike>(zodObject: T) =>
  objectParameters('query', zodObject, 'The schema given to ApiQueries()');

export const ApiParams = <T extends ObjectSchemaLike>(zodObject: T) =>
  objectParameters('path', zodObject, 'The schema given to ApiParams()');

/** The file of the call to the function that calls this one. */
export function getCallsiteFile(): string {
  return callsiteOf(callsites()[2]).file;
}

/**
 * The call to the function that calls this one: its file, and where in that file it is,
 * `line:column`. The same for the same call however many times a module runner evaluates the file.
 */
export function getCallsite(): { file: string; site: string } {
  return callsiteOf(callsites()[2]);
}

function callsiteOf(callsite: ReturnType<typeof callsites>[number] | undefined) {
  if (!callsite) {
    throw failure('Callsite not found');
  }
  const fileName = callsite.getFileName();
  if (!fileName) {
    throw failure('Callsite file not found');
  }
  return {
    file: callsiteFileToPath(fileName),
    site: `${callsite.getLineNumber()}:${callsite.getColumnNumber()}`,
  };
}
