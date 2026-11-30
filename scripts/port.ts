// Prints a port of this repository's block, by its name in ../ports.ts, as this checkout has it,
// for a package.json script that passes one on its command line: `node scripts/port.ts docs`.
import { PORTS, port, type PortName } from '../ports.ts';

const [name] = process.argv.slice(2);
if (!name || !Object.hasOwn(PORTS, name)) {
  process.stderr.write(
    `usage: node scripts/port.ts <name>, one of: ${Object.keys(PORTS).join(', ')}\n`,
  );
  process.exit(2);
}
process.stdout.write(`${port(name as PortName)}\n`);
