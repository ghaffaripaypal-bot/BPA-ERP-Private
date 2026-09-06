import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanroomMatches,validDelivery} from '../app/lib/cleanroom-matching.mjs';
test('only exact normalized name or authoritative catalog code matches with the same unit',()=>{
 const line={itemName:'تیغ سایز 5',itemCode:'CODE-5',unit:'عدد'};
 assert.equal(cleanroomMatches(line,{itemName:'تیغ تروکار سایز 5',catalogCode:'CODE-5',unit:'عدد'}),true);
 assert.equal(cleanroomMatches(line,{itemName:'تیغ تروکار سایز 5',catalogCode:'OTHER',unit:'عدد'}),false);
 assert.equal(cleanroomMatches(line,{itemName:'تیغ سایز ۵',unit:'عدد'}),true);
 assert.equal(cleanroomMatches(line,{itemName:line.itemName,unit:'بسته'}),false);
 const req={lines:[{...line,id:'L',requestedQty:0,deliveredQty:0}]};
 const stock=[{...line,id:'I',currentQty:10}];
 assert.equal(validDelivery(req,stock,{}),false);
 assert.equal(validDelivery(req,stock,{L:{inventoryItemId:'I',quantity:'11'}}),false);
 assert.equal(validDelivery(req,stock,{L:{inventoryItemId:'I',quantity:'7'}}),true);
});
