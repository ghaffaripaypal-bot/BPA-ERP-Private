import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('approving a count without variance does not rewrite last_movement_at',()=>{
 const source=readFileSync(new URL('../app/api/inventory-counts/route.ts',import.meta.url),'utf8');
 const loop=source.slice(source.indexOf('for (const line of lines.results)'),source.indexOf('statements.push(',source.indexOf('approved_at = CURRENT_TIMESTAMP')));
 assert.match(loop,/if \(variance === 0\) continue;/);
 const movement=loop.indexOf('last_movement_at');
 const skip=loop.indexOf('if (variance === 0) continue;');
 assert.ok(skip>=0 && movement>skip,'zero-variance lines must be skipped before last_movement_at is written');
 assert.match(loop,/INSERT INTO inventory_movements/);
});
