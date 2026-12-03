// Development: engine type-check watch, API server watch, and the Vite dev server.
import { spawn } from 'node:child_process';

const procs = [
  ['engine', 'npx', ['tsc', '-p', 'packages/engine', '--watch', '--preserveWatchOutput']],
  ['server', 'npx', ['tsx', 'watch', 'apps/server/src/index.ts']],
  ['web', 'npm', ['run', 'dev', '-w', '@fundedgym/web']],
];
for (const [name, cmd, args] of procs) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = (d) => d.toString().split('\n').filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
  p.stdout.on('data', tag);
  p.stderr.on('data', tag);
  p.on('exit', (code) => console.log(`[${name}] exited ${code}`));
}
