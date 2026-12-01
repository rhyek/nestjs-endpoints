// This repository's local ports. Its block in ~/Dev/reserved_port_ranges.txt is 22500-22549.
//
// Every port the repository listens on is in PORTS, by name, and everything else reads it from
// there: `port(name)` in TypeScript, `node scripts/port.ts <name>` in a package.json script.
//
// A managed worktree (~/Dev/synced-utils/docs/git-workflow.md) has a block of its own, so that two
// checkouts can run the same suite at once. The `.env.worktree` at its root says how far that block
// sits from this repository's. The main checkout has no such file, and its ports are the block's
// own.
import fs from 'node:fs';
import net from 'node:net';

const BLOCK = { first: 22500, last: 22549 };

/** Each port of the block, as the main checkout has it. */
export const PORTS = {
  // The two apps the benchmarks compare (benchmarks/ports.ts).
  'benchmark-nestjs-endpoints-app': 22500,
  'benchmark-nestjs-app': 22501,
  // The journey's API and web app dev servers.
  'journey-api': 22510,
  'journey-web': 22511,
  // test-app-express as the React Query specs run it.
  'react-query-api': 22520,
  // test-app-express under `pnpm dev`, which test-react-query-client's `dev` page calls.
  'dev-api': 22521,
  // The documentation site's dev and preview servers.
  docs: 22530,
  // The build eval (maintenance/scripts/agent-eval/build): the API it probes once an agent is done,
  // and the `PORT` each agent's own run of the app gets, one per run at a time.
  'agent-eval-api': 22540,
  'agent-eval-run-1': 22541,
  'agent-eval-run-2': 22542,
  'agent-eval-run-3': 22543,
  'agent-eval-run-4': 22544,
  'agent-eval-run-5': 22545,
  'agent-eval-run-6': 22546,
  'agent-eval-run-7': 22547,
  'agent-eval-run-8': 22548,
  'agent-eval-run-9': 22549,
} as const;

export type PortName = keyof typeof PORTS;

// A port given twice, or outside the block, fails whatever loads this module first.
const owners = new Map<number, string>();
for (const [name, value] of Object.entries(PORTS)) {
  if (value < BLOCK.first || value > BLOCK.last) {
    throw new Error(
      `ports.ts: ${name} is ${value}, outside the block ${BLOCK.first}-${BLOCK.last}`,
    );
  }
  const owner = owners.get(value);
  if (owner) {
    throw new Error(
      `ports.ts: ${name} and ${owner} are both ${value}: give each a port of its own`,
    );
  }
  owners.set(value, name);
}

const shift = (() => {
  try {
    const env = fs.readFileSync(new URL('./.env.worktree', import.meta.url), 'utf8');
    return Number(/^WORKTREE_PORT_SHIFT=(-?\d+)$/m.exec(env)?.[1] ?? 0);
  } catch {
    return 0;
  }
})();

/** The port named `name`, as this checkout has it. */
export function port(name: PortName): number {
  return PORTS[name] + shift;
}

function accepts(host: string, value: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: value });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * Throws if anything accepts a connection on the port of one of `names`, over IPv4 or IPv6. A
 * server that listens on every address starts beside one that holds the port on `localhost` alone,
 * on macOS, and the requests meant for it reach the other: so a suite checks before it starts its
 * own.
 */
export async function assertPortsFree(...names: PortName[]): Promise<void> {
  for (const value of names.map(port)) {
    for (const host of ['127.0.0.1', '::1']) {
      if (await accepts(host, value)) {
        throw new Error(
          `Port ${value} is already taken on ${host}: stop what listens there ` +
            `(lsof -nP -iTCP:${value} -sTCP:LISTEN), then run the suite again.`,
        );
      }
    }
  }
}
