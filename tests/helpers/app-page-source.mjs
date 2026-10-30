import {readFileSync} from 'node:fs';

// Explicit production modules only. Source-execution adapters must fail when an
// actual declaration disappears; they must never fall back to a saved snapshot.
const modules=[
 '../../app/components/workspaces/WorkspaceTypes.ts',
 '../../app/components/workspaces/WorkspaceShared.tsx',
 '../../app/components/workspaces/WorkspacePrivate.tsx',
 '../../app/components/workspaces/WorkspaceViews.tsx',
 '../../app/page.tsx',
];
export function readAppPageSource(){
 return modules.map(file=>readFileSync(new URL(file,import.meta.url),'utf8')).join('\n');
}
