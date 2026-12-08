import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, '..');
const outDir = path.join(appDir, 'qa-screenshots');
fs.mkdirSync(outDir, { recursive: true });

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;

const electronApp = await electron.launch({
  args: [path.join(appDir, 'electron/main.js')],
  cwd: appDir,
  env: cleanEnv
});

try {
  const page = await electronApp.firstWindow();
  await page.waitForSelector('.note-title-input', { timeout: 15000 });
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });

  // Verify initial Welcome note loaded
  const initialTitle = await page.inputValue('.note-title-input');
  assert.equal(initialTitle, 'Welcome to Notes');

  // Test creating a new note and typing in Tiptap
  await page.click('button[aria-label="New Note"]');
  await page.waitForTimeout(300);
  await page.fill('.note-title-input', 'Architecture Review');
  await page.click('.ProseMirror');
  await page.keyboard.type('Testing rich-text editing in Electron with Tiptap 3.');
  await page.waitForTimeout(600); // Allow 350ms debounced autosave

  // Verify word count updated
  const headerText = await page.textContent('.canvas-header');
  assert.ok(headerText.includes('words'), `Expected word count in header, got: ${headerText}`);

  // Select Welcome note again to verify rich content & capture screenshots
  await page.click('text=Welcome to Notes');
  await page.waitForTimeout(300);

  const scenarios = [
    { name: 'liquid-glass-light-1440x900', theme: 'liquid-glass', appearance: 'light', width: 1440, height: 900 },
    { name: 'liquid-glass-dark-1440x900', theme: 'liquid-glass', appearance: 'dark', width: 1440, height: 900 },
    { name: 'sequoia-light-1280x800', theme: 'sequoia', appearance: 'light', width: 1280, height: 800 },
    { name: 'sequoia-dark-1920x1080', theme: 'sequoia', appearance: 'dark', width: 1920, height: 1080 }
  ];

  for (const s of scenarios) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.evaluate(
      async ({ theme, appearance }) => {
        await window.electronAPI.preferences.set('designLanguage', theme);
        await window.electronAPI.preferences.set('appearance', appearance);
        document.documentElement.setAttribute('data-theme', theme);
        document.documentElement.setAttribute('data-appearance', appearance);
      },
      { theme: s.theme, appearance: s.appearance }
    );
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, `${s.name}.png`) });
  }

  console.log('Visual QA & Electron UI verification passed! Screenshots saved to app/qa-screenshots/');
} finally {
  await electronApp.close();
}
