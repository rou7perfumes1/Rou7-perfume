// Runs tests/db/purchase-meta.sql against the LOCAL Supabase (docker). Skips when it is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CONTAINER = 'supabase_db_Rou7-perfume';
const up = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-q'], { encoding: 'utf8' });

test('purchase meta DB: checkout saves browser ids, claim returns and deletes them', { skip: up.status !== 0 && 'local Supabase not running' }, () => {
  const sql = readFileSync(new URL('./db/purchase-meta.sql', import.meta.url), 'utf8');
  const run = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-q'], { input: sql, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PURCHASE_META_DB_OK/, run.stderr || run.stdout);
});
