import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
test('general bootstrap does not depend on per-view alert callback identity',()=>{const s=readAppPageSource(),a=s.indexOf('  useEffect(() => {',s.indexOf('const isReportView=')),b=s.indexOf('  }, [',a),end=s.indexOf('  ]);',b);assert.doesNotMatch(s.slice(b,end),/\brefreshAlerts\b/);});
