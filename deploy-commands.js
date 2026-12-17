import fs from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compiledEntry = path.join(__dirname, 'compiled', 'deploy-commands.js');

if (!fs.existsSync(compiledEntry)) {
  console.log('[Deploy] compiled/deploy-commands.js not found — compiling TypeScript into compiled/...');
  execSync('npm run build', { cwd: __dirname, stdio: 'inherit' });
}

await import('./compiled/deploy-commands.js');
