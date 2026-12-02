import path from 'node:path';

/** A file of this app, as the package's errors name it: from the app's folder. */
export const shown = (file: string) => file.split('/').join(path.sep);
