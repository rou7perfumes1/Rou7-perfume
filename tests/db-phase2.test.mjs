// Phase 2 stock tests against the LOCAL Supabase (docker). Skips when it is not running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CONTAINER = 'supabase_db_Rou7-perfume';
const up = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-q'], { encoding: 'utf8' });
const skip = up.status !== 0 && 'local Supabase not running';
const psql = sql => spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' });
const psqlAsync = sql => new Promise(resolve => {
  const child = spawn('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qtA', '-v', 'ON_ERROR_STOP=1']);
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  child.on('close', code => resolve({ code, out }));
  child.stdin.end(sql);
});

test('phase 2 DB: FIFO deduction, restore, size lock, packaging, margins', { skip }, () => {
  const run = psql(readFileSync(new URL('./db/phase2.sql', import.meta.url), 'utf8'));
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PHASE2_DB_OK/, run.stderr || run.stdout);
});

test('phase 2 DB: two orders at the same moment cannot take the same ml', { skip }, async () => {
  const setup = psql(`
    insert into products (name, price, notes) values ('__test_race', 500, '{"sizes":[{"size":"10 مل","price":500}]}') returning id;`);
  assert.equal(setup.status, 0, setup.stderr);
  const pid = setup.stdout.trim();
  psql(`insert into source_bottles (product_id, original_ml, remaining_ml, purchase_price) values ('${pid}', 100, 15, 1000);`);
  const order = `select create_public_order('Race Test', '01000000000', 'Cairo test address', '[{"id":"${pid}","qty":1,"selectedSize":"10 مل"}]'::jsonb) ->> 'order_number';`;
  try {
    const first = psqlAsync(`begin; ${order} select pg_sleep(1.5); commit;`);
    await new Promise(r => setTimeout(r, 400));
    const second = psqlAsync(order);
    const results = await Promise.all([first, second]);
    const ok = results.filter(r => r.code === 0).length;
    const refused = results.filter(r => /INSUFFICIENT_STOCK/.test(r.out)).length;
    assert.deepEqual({ ok, refused }, { ok: 1, refused: 1 }, results.map(r => r.out).join('\n'));
    assert.equal(psql(`select rou7_product_ml('${pid}');`).stdout.trim(), '5.0');
  } finally {
    psql(`delete from stock_movements where product_id = '${pid}';
      delete from orders where items @> '[{"id":"${pid}"}]';
      delete from source_bottles where product_id = '${pid}';
      delete from products where id = '${pid}';`);
  }
});
