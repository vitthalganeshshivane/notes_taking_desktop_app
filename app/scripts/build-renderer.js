import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild-wasm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, '..');
const distDir = path.join(appDir, 'dist');
const assetsDir = path.join(distDir, 'assets');

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(appDir, 'src/renderer/main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'esm',
  platform: 'browser',
  conditions: ['production'],
  target: ['chrome130'],
  jsx: 'automatic',
  outfile: path.join(assetsDir, 'main.js'),
  loader: {
    '.js': 'jsx',
    '.jsx': 'jsx',
    '.css': 'css',
    '.svg': 'dataurl',
    '.png': 'dataurl',
    '.woff2': 'file',
    '.woff': 'file',
    '.ttf': 'file'
  },
  define: {
    'process.env.NODE_ENV': '"production"'
  }
});

// Copy Excalidraw offline assets (fonts, locales, data) into app/dist/excalidraw-assets/
const excalidrawProdDir = path.join(appDir, 'node_modules/@excalidraw/excalidraw/dist/prod');
const excalidrawDestDir = path.join(distDir, 'excalidraw-assets');
for (const sub of ['fonts', 'locales', 'data']) {
  const srcSub = path.join(excalidrawProdDir, sub);
  if (fs.existsSync(srcSub)) {
    fs.cpSync(srcSub, path.join(excalidrawDestDir, sub), { recursive: true });
  }
}

const html = `<!doctype html>
<html lang="en" data-theme="liquid-glass" data-appearance="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: file:; font-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*;"
    />
    <title>Notes</title>
    <link rel="icon" type="image/png" href="./icon.png" />
    <link rel="stylesheet" href="./assets/main.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./assets/main.js"></script>
  </body>
</html>
`;

const iconSrc = path.join(appDir, 'assets/icon.png');
if (fs.existsSync(iconSrc)) {
  fs.copyFileSync(iconSrc, path.join(distDir, 'icon.png'));
}
fs.writeFileSync(path.join(distDir, 'index.html'), html, 'utf8');
console.log('Built renderer into app/dist/ successfully.');
