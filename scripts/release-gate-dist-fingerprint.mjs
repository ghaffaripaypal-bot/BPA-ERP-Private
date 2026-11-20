// Prints one SHA-256 fingerprint of every file under a build directory (default: dist).
// The deploy script stores it in the gate receipt and recomputes it before reusing that
// receipt, so a skipped gate can only package the exact build that passed it.
import {createHash} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'dist');
async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else if (entry.isFile()) files.push(full);
    else throw Error('Unsupported build entry: ' + path.relative(root, full));
  }
  return files;
}
const relative = (await walk(root)).map(file => path.relative(root, file).split(path.sep).join('/')).sort();
if (!relative.length) throw Error('Build directory is empty: ' + root);
const hash = createHash('sha256');
for (const name of relative) {
  const content = await readFile(path.join(root, ...name.split('/')));
  hash.update(name + '\0' + createHash('sha256').update(content).digest('hex') + '\n');
}
console.log(hash.digest('hex'));
