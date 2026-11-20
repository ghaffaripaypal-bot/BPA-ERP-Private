import fs from 'node:fs';
const f='tests/rendered-html.test.mjs';let s=fs.readFileSync(f,'utf8');
const a='  const purchaseView = await readFile(new URL("../app/components/workspaces/PurchaseView.tsx", import.meta.url), "utf8");\n';
if(!s.includes(a))throw Error('a');
s=s.replace(a,a+"  // Receipt-discrepancy reporting is gated by the receive stage grant and the request buyer, never a fixed account id.\n  assert.doesNotMatch(purchaseView, /usr-[a-z-]+/);\n");
fs.writeFileSync(f,s);
