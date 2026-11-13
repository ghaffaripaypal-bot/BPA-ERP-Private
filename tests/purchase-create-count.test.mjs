import test from 'node:test';
import assert from 'node:assert/strict';
import * as form from '../app/lib/purchase-form.mjs';
import {isPurchaseCountUnit} from '../app/lib/purchase-shortage-presentation.mjs';
const row={catalogItemId:'C',itemName:'قطعه',quantity:'۲٫۵',unit:'عدد',warehouseId:'W'};
test('CREATE quantity policy rejects fractions for exactly the four explicit count units with a field path',()=>{
 assert.equal(typeof form.purchaseCreateQuantityIssues,'function');
 for(const unit of ['عدد','کارتن','بسته','ست']){
  const [issue]=form.purchaseCreateQuantityIssues([{...row,unit}]);
  assert.equal(issue.path,'items[0].quantity');assert.equal(issue.target,'purchase-quantity-0');assert.match(issue.message,/صحیح/);
  assert.deepEqual(form.purchaseCreateQuantityIssues([{...row,unit,quantity:'۱۲۰'}]),[]);
  assert.ok(form.purchaseCreateQuantityIssues([{...row,unit,quantity:1e-19}]).length);
 }
});
test('CREATE policy preserves weight, volume, rolls, unknown units and the existing unrestricted precision',()=>{
 assert.equal(typeof form.purchaseCreateQuantityIssues,'function');
 for(const unit of ['گرم','کیلوگرم','میلی‌لیتر','لیتر','رول','واحد نامشخص'])
  assert.deepEqual(form.purchaseCreateQuantityIssues([{...row,unit,quantity:'۰٫۱۲۳۴۵۶۷'}]),[]);
 assert.deepEqual(form.purchaseCreateQuantityIssues([{...row,quantity:'999999999999'}]),[]);
});
test('existing edit review and source rows are unchanged; CREATE errors identify the offending middle row',()=>{
 assert.equal(typeof form.purchaseCreateQuantityIssues,'function');
 const rows=[{...row,catalogItemId:'A',quantity:'2'},{...row,catalogItemId:'B'},{...row,catalogItemId:'C',unit:'کیلوگرم',quantity:'0.12345'}],before=JSON.stringify(rows);
 assert.deepEqual(form.purchaseItemsReview(rows,[{id:'W',isActive:1}]),[]);
 const issues=form.purchaseCreateQuantityIssues(rows);assert.equal(issues.length,1);assert.equal(issues[0].path,'items[1].quantity');
 assert.equal(JSON.stringify(rows),before);
});

test('PUR-02 CREATE shares option A unit kind: 12.3 rejected for countable and accepted exact for measured',()=>{
 assert.equal(form.purchaseCreateQuantityIssues([{...row,quantity:12.3,unit:'عدد'}])[0].path,'items[0].quantity');
 assert.deepEqual(form.purchaseCreateQuantityIssues([{...row,quantity:13,unit:'عدد'}]),[]);
 assert.deepEqual(form.purchaseCreateQuantityIssues([{...row,quantity:12.3,unit:'کیلوگرم'}]),[]);
 for(const unit of ['عدد','کارتن','بسته','ست'])assert.equal(isPurchaseCountUnit(unit),true);
 for(const unit of ['کیلوگرم','گرم','لیتر'])assert.equal(isPurchaseCountUnit(unit),false);
});
