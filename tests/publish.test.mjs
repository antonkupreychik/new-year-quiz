import test from 'node:test';
import assert from 'node:assert/strict';
import { findDatabase, publish } from '../scripts/publish.mjs';

const uuid = 'e4a7c9d0-b2a4-4b23-8def-123456789abc';
const database = { name: 'new-year-quiz', uuid };
const config = { name: 'new-year-quiz', d1_databases: [{ binding: 'DB', database_name: 'new-year-quiz', migrations_dir: 'migrations' }] };
function fixture(initial, failMigration = false) {
  const calls = [];
  let dbs = initial;
  let generated;
  let cleaned = false;
  return {
    calls, get generated() { return generated; }, get cleaned() { return cleaned; },
    options: {
      run(args) {
        calls.push(args);
        if (args[1] === 'list') return JSON.stringify(dbs);
        if (args[1] === 'create') dbs = [database];
        if (args[1] === 'migrations' && failMigration) throw Error('Migration failed');
      },
      makeConfig(value) { generated = value; return '.wrangler.deploy.test.jsonc'; },
      cleanup() { cleaned = true; },
      log() {}
    }
  };
}
test('reuses existing D1, injects UUID, migrates before deploy', () => {
  const f = fixture([database]);
  publish(config, f.options);
  assert.deepEqual(f.calls.map(c => c.slice(0, 2)), [['d1','list'], ['d1','migrations'], ['deploy','--config']]);
  assert.equal(f.generated.d1_databases[0].database_id, uuid);
  assert.equal(config.d1_databases[0].database_id, undefined);
  assert.ok(f.cleaned);
});
test('creates once if missing, resolves ID and migrates', () => {
  const f = fixture([]);
  publish(config, f.options);
  assert.deepEqual(f.calls.map(c => c.slice(0, 2)), [['d1','list'], ['d1','create'], ['d1','list'], ['d1','migrations'], ['deploy','--config']]);
});
test('migration failure prevents deploy and removes temp config', () => {
  const f = fixture([database], true);
  assert.throws(() => publish(config, f.options), /Migration failed/);
  assert.ok(f.cleaned);
  assert.ok(!f.calls.some(c => c[0] === 'deploy'));
});
test('migrate-only does not publish; duplicate names fail safely', () => {
  const f = fixture([database]);
  publish(config, { ...f.options, migrateOnly: true });
  assert.ok(!f.calls.some(c => c[0] === 'deploy'));
  assert.throws(() => findDatabase([database, database], database.name), /Ambiguous/);
});
