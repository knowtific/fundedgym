import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * A secret from the environment: NAME, or the contents of the file named by NAME_FILE (Docker /
 * Kubernetes secrets mount files, so the value never appears in `docker inspect`).
 */
export function secret(name: string): string {
  const file = process.env[`${name}_FILE`];
  if (file) {
    try {
      return fs.readFileSync(file, 'utf8').trim();
    } catch (e) {
      throw new Error(`${name}_FILE=${file} cannot be read: ${(e as Error).message}`);
    }
  }
  return (process.env[name] ?? '').trim();
}

/** Repo root, whether running from src/ (tsx) or dist/ (node). */
export const ROOT = path.resolve(here, '..', '..', '..');

export const config = {
  dataDir: path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data')),
  webDist: path.resolve(process.env.WEB_DIST ?? path.join(ROOT, 'apps', 'web', 'dist')),
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8787),
  password: secret('APP_PASSWORD'),
  /**
   * Set by docker-compose when the published port is bound to 127.0.0.1 on the host, so the
   * container may listen on 0.0.0.0 without a password. Remove both together.
   */
  localOnly: process.env.FUNDEDGYM_LOCAL_ONLY === '1',
};

export function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}
