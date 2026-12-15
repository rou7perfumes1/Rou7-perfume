// The retired custom gift box against the LOCAL Supabase (docker). Skips when it is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CONTAINER = 'supabase_db_Rou7-perfume';
const up = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-q'], { encoding: 'utf8' });
const skip = up.status !== 0 && 'local Supabase not running';

test('orders DB: a hand-made custom gift box row is refused, normal orders still go through', { skip }, () => {
  const run = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'],
    { input: readFileSync(new URL('./db/custom-box.sql', import.meta.url), 'utf8'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr + run.stdout, /CUSTOM_BOX_DB_OK/, run.stderr || run.stdout);
});
