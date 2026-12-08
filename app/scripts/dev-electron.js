import { spawn, execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, '..');

// Build renderer bundle using pure-WASM esbuild-wasm
execSync('node scripts/build-renderer.js', { cwd: appDir, stdio: 'inherit' });

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;
delete cleanEnv.VITE_DEV_SERVER_URL;

const electronBin = path.join(appDir, 'node_modules/electron/dist/electron.exe');
const electronProc = spawn(electronBin, ['.'], {
  cwd: appDir,
  stdio: 'inherit',
  env: cleanEnv
});

electronProc.on('exit', (code) => {
  process.exit(code ?? 0);
});
