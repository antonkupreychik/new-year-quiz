import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function findDatabase(databases, name) {
  if (!Array.isArray(databases)) throw new Error('Unexpected D1 list response');
  const matches = databases.filter(db => db.name === name);
  if (matches.length > 1) throw new Error(`Ambiguous D1 database name: ${name}`);
  const id = matches[0]?.uuid;
  if (matches.length && (typeof id !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))) {
    throw new Error(`Invalid database ID for ${name}`);
  }
  return id ?? null;
}

export function publish(config, { run, makeConfig, cleanup, migrateOnly = false, log = console.log }) {
  const db = config.d1_databases?.find(binding => binding.binding === 'DB');
  if (!db?.database_name) throw new Error('The DB binding must specify database_name');
  const list = () => JSON.parse(run(['d1', 'list', '--json'], { capture: true }));
  let id = db.database_id || findDatabase(list(), db.database_name);
  if (!id) {
    log(`[deploy] Creating D1 database ${db.database_name}`);
    run(['d1', 'create', db.database_name, '--update-config=false']);
    id = findDatabase(list(), db.database_name);
    if (!id) throw new Error('D1 database did not appear after creation');
  } else {
    log(`[deploy] Reusing D1 database ${db.database_name}`);
  }
  const resolved = { ...config, d1_databases: config.d1_databases.map(binding =>
    binding.binding === 'DB' ? { ...binding, database_id: id } : binding
  ) };
  const tmp = makeConfig(resolved);
  try {
    log('[deploy] Applying database migrations');
    run(['d1', 'migrations', 'apply', 'DB', '--remote', '--config', tmp]);
    if (!migrateOnly) {
      log('[deploy] Deploying Worker with migrated DB');
      run(['deploy', '--config', tmp]);
      log('[deploy] Complete');
    }
  } finally {
    cleanup(tmp);
  }
}

function main() {
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
  const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
  publish(config, {
    migrateOnly: process.argv.includes('--migrate-only'),
    run(args, { capture = false } = {}) {
      const result = spawnSync(process.execPath, [wrangler, ...args], {
        encoding: 'utf8',
        env: { ...process.env, CI: process.env.CI ?? 'true', NO_COLOR: '1' },
        stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit'
      });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(`Wrangler command failed: ${args.join(' ')} (exit ${result.status ?? result.signal})`);
      return result.stdout ?? '';
    },
    makeConfig(config) {
      // The file must stay at the repo root so paths to assets, Worker and migrations remain relative to it.
      const filename = `.wrangler.deploy.${process.pid}.jsonc`;
      writeFileSync(filename, JSON.stringify(config, null, 2), { flag: 'wx' });
      return filename;
    },
    cleanup(filename) { rmSync(filename, { force: true }); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { console.error('[deploy]', error.message); process.exitCode = 1; }
}
