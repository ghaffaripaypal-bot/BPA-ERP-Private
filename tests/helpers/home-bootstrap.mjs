import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Run the shell's own view predicates and startup effects with recorded reads.
const source = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8');
const start = source.indexOf('const isAlertsView=');
const deferred = source.indexOf('const deferred = window.setTimeout(', start);
const end = source.lastIndexOf('  useEffect(', deferred);
assert.ok(start >= 0 && end > start && deferred > end, 'Home startup effects must precede deferred view loading');
const code = ts.transpileModule(source.slice(start, end), {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText;

export function homeBootstrap(view, userId = 'fixture') {
  const calls = [];
  const effects = [];
  const readers = Object.fromEntries(['refreshPlans', 'refreshWarehouses', 'refreshNotifications', 'refreshAlerts'].map(name => [name, () => calls.push(name)]));
  const inputs = {
    view, currentUser: {id: userId}, loggedIn: true, ...readers,
    useEffect(run, dependencies) {
      const before = calls.length;
      run();
      effects.push({calls: calls.slice(before), dependencies});
    },
  };
  new Function(...Object.keys(inputs), code)(...Object.values(inputs));
  return {calls, effects, readers};
}
