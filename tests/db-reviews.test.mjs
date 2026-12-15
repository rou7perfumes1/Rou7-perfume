// Product reviews against the LOCAL Supabase (docker). Skips when it is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CONTAINER = 'supabase_db_Rou7-perfume';
const up = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-q'], { encoding: 'utf8' });
const skip = up.status !== 0 && 'local Supabase not running';

test('reviews DB: only buyers of delivered orders, one per perfume, shown after approval, first name only', { skip }, () => {
  const run = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'],
    { input: readFileSync(new URL('./db/reviews.sql', import.meta.url), 'utf8'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /REVIEWS_DB_OK/, run.stderr || run.stdout);
});

test('guest reviews DB: only while the admin keeps them open, pending, no links, 3 an hour per visitor', { skip }, () => {
  const run = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'],
    { input: readFileSync(new URL('./db/guest-reviews.sql', import.meta.url), 'utf8'), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /GUEST_REVIEWS_DB_OK/, run.stderr || run.stdout);
});
