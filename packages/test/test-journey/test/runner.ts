// How the journey runs the API in development: one of the commands of the Development guide
// (docs/guide/development.md), each of which the docs say works. `JOURNEY_RUNNER` picks it, and
// the Nest CLI's is the one a run without it takes.

export type Runner = {
  /** What the spec calls it in its names. */
  name: string;
  /** The API's `start:dev` script. */
  devScript: string;
  /** The packages the API adds for it, at set versions, as dev dependencies. */
  packages: string[];
  /** The packages among them whose install scripts the project decides not to run. */
  skippedBuilds: string[];
  /** What it prints as it begins to compile or restart for a change it saw. */
  changeDetected: string;
  /**
   * What it prints once it has compiled what it saw, where it compiles before it starts the app.
   * An app it started from an earlier compile can print that it started after a later compile
   * began, so only a start after this counts.
   */
  compiled?: string;
  /**
   * Whether it restarts the app for a change to any file the app loaded, a package's included,
   * as `node --watch` does. The Nest CLI restarts it for the app's own files only.
   */
  restartsForLoadedFiles: boolean;
  /** Whether the app module turns on `watch`, which only `node --watch` needs. */
  watch: boolean;
};

const nodeWatch = (loader: string) =>
  `NODE_ENV=development node --watch --import ${loader} src/main.ts`;

export const RUNNERS = {
  nest: {
    name: 'nest start --watch',
    devScript: 'nest start --watch',
    packages: [],
    skippedBuilds: [],
    changeDetected: 'File change detected',
    compiled: 'Watching for file changes.',
    restartsForLoadedFiles: false,
    watch: false,
  },
  oxc: {
    name: 'node --watch and the oxc loader',
    devScript: nodeWatch('@oxc-node/core/register'),
    packages: ['@oxc-node/core@1.0.1'],
    skippedBuilds: [],
    changeDetected: "Restarting '",
    restartsForLoadedFiles: true,
    watch: true,
  },
  swc: {
    name: 'node --watch and the SWC loader',
    devScript: nodeWatch('@swc-node/register/esm-register'),
    packages: ['@swc-node/register@1.12.1', '@swc/core@1.16.22'],
    // Its install script only checks that the binary its platform's package brought loads.
    skippedBuilds: ['@swc/core'],
    changeDetected: "Restarting '",
    restartsForLoadedFiles: true,
    watch: true,
  },
} satisfies Record<string, Runner>;

const chosen = process.env.JOURNEY_RUNNER ?? 'nest';
if (!(chosen in RUNNERS)) {
  throw new Error(
    `JOURNEY_RUNNER is "${chosen}": one of ${Object.keys(RUNNERS).join(', ')}, or unset for nest`,
  );
}

/** The runner this run of the journey takes. */
export const runner: Runner = RUNNERS[chosen as keyof typeof RUNNERS];
