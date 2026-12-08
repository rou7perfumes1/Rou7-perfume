// Admin writes against the LOCAL Supabase (docker), as the authenticated role. Skips when it is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CONTAINER = 'supabase_db_Rou7-perfume';
const up = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-q'], { encoding: 'utf8' });
const skip = up.status !== 0 && 'local Supabase not running';

test('phase 4 DB: an aal2 admin can save products, sizes and categories; a customer cannot', { skip }, () => {
  const run = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'],
    { input: readFileSync(new URL('./db/phase4.sql', import.meta.url), 'utf8'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PHASE4_DB_OK/, run.stderr || run.stdout);
});
