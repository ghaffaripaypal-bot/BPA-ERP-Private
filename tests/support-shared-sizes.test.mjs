import test from 'node:test';
import assert from 'node:assert/strict';
import {supportPartSuggestions, supportSizeSuggestions, validateModuleOperation} from '../app/lib/production-activity.mjs';

test('deburring offers shared 10 and 12 parts and saves their size unchanged', () => {
 const parts = supportPartSuggestions('پلیسه‌گیری', ['قطعه موجود']);
 for (const part of ['محافظ شفت سایز ۱۰ و ۱۲', 'درب آپر سایز ۱۰ و ۱۲', 'شفت پلی کربنات سایز ۱۰ و ۱۲']) assert.ok(parts.includes(part));
 assert.ok(parts.includes('قطعه موجود'));
 assert.ok(supportSizeSuggestions('پلیسه‌گیری').includes('۱۰ و ۱۲'));
 assert.ok(!supportSizeSuggestions('نظافت').includes('۱۰ و ۱۲'));
 const supportWork = {partName: parts[0], size: '۱۰ و ۱۲', quantity: 10, productName: ''};
 assert.deepEqual(validateModuleOperation({supportWork}, {activityName:'پلیسه‌گیری', moduleName:''}).supportWork, supportWork);
});
