import test from'node:test';import assert from'node:assert/strict';import {purchaseActualSummary}from'../app/lib/purchase-actual-ui.mjs';
test('actual shortage display uses the same exact decimal quantity as receipt accounting',()=>assert.equal(purchaseActualSummary({quantity:.3,actualPurchaseVersion:1,purchasedQuantity:.1}).shortage,.2));
