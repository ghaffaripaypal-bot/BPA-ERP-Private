import test from 'node:test';
import assert from 'node:assert/strict';
import {materialNeedQuantity} from '../app/lib/material-need-quantity.mjs';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test('material needs uses approved roll conversions instead of the raw BOM count', () => {
  assert.equal(materialNeedQuantity({quantity:'1/4', unit:'عدد'}), 0.25);
  near(materialNeedQuantity({quantity:'1', unit:'عدد', itemCode:'EL022'}, {id:'C', code:'EL022', baseUnit:'رول'}), 1/5000);
  near(materialNeedQuantity({quantity:'1', unit:'عدد', itemCode:'EC013'}, {id:'C', code:'EC013', baseUnit:'رول'}), 1/10000);
  near(materialNeedQuantity({quantity:'1', unit:'عدد', itemCode:'EL009'}, {id:'C', code:'EL009', baseUnit:'رول'}), 1/500);
  assert.equal(materialNeedQuantity({quantity:'1', unit:'رول', itemCode:'EL022'}, {id:'C', code:'EL022', baseUnit:'رول'}), 1);
  near(materialNeedQuantity({quantity:'2', unit:'گرم', itemCode:'RM1'}, {id:'C', code:'RM1', baseUnit:'کیلوگرم'}), 0.002);
  assert.equal(materialNeedQuantity({quantity:'bad', unit:'عدد'}), null);
});