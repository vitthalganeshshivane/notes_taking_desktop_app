import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, closeDb } from '../src/config/database.js';
import { ADMIN_EMAIL, normalizeExcalidrawLib } from '../src/routes/libraryRoutes.js';
import { CS_LIBRARY_ITEMS } from '../../app/src/renderer/features/whiteboards/csLibrary.generated.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconLibsDir = path.resolve(__dirname, '../../app/lib/icon_libraries');

const CATEGORY_MAP = {
  'aws-architecture-icons.excalidrawlib': 'AWS Architecture',
  'aws-serverless-icons-v2.excalidrawlib': 'AWS Serverless',
  'basic-system-design.excalidrawlib': 'System Design',
  'basic-ux-wireframing-elements.excalidrawlib': 'UX Wireframing',
  'dashboard-charts.excalidrawlib': 'Dashboard & Charts',
  'db-eng.excalidrawlib': 'Database Engineering',
  'desktop-resolutions.excalidrawlib': 'Desktop Resolutions',
  'drwnio.excalidrawlib': 'Flowcharts & Diagrams',
  'ecommerce-mobile-ui.excalidrawlib': 'Mobile UI',
  'gcp-icons.excalidrawlib': 'Google Cloud (GCP)',
  'google-icons.excalidrawlib': 'Google Material Icons',
  'it-icons.excalidrawlib': 'IT & Infrastructure',
  'vmware-architecture-design.excalidrawlib': 'VMware Architecture'
};

async function upsertCategory(col, category, items) {
  const now = new Date().toISOString();
  const ops = items.map((item, idx) => ({
    replaceOne: {
      filter: { _id: `${category}::${item.id}` },
      replacement: {
        _id: `${category}::${item.id}`,
        category,
        itemId: item.id,
        name: item.name || '',
        orderIndex: idx,
        item,
        uploadedBy: ADMIN_EMAIL,
        updatedAt: now
      },
      upsert: true
    }
  }));

  // Batch in chunks of 100 to avoid oversized Atlas writes
  for (let i = 0; i < ops.length; i += 100) {
    await col.bulkWrite(ops.slice(i, i + 100), { ordered: false });
  }
}

async function seed() {
  const db = await getDb();
  const col = db.collection('icon_libraries');
  let total = 0;

  // 1. Seed built-in 104 CS & System Design items
  await upsertCategory(col, 'Computer Science & System Design', CS_LIBRARY_ITEMS);
  console.log(`Seeded "Computer Science & System Design": ${CS_LIBRARY_ITEMS.length} items`);
  total += CS_LIBRARY_ITEMS.length;

  // 2. Seed all .excalidrawlib files from app/lib/icon_libraries/
  if (fs.existsSync(iconLibsDir)) {
    const files = fs.readdirSync(iconLibsDir).filter((f) => f.endsWith('.excalidrawlib') && !f.includes('(1)'));
    for (const file of files) {
      const category = CATEGORY_MAP[file] || file.replace(/\.excalidrawlib$/, '').replace(/[-_]+/g, ' ');
      const raw = JSON.parse(fs.readFileSync(path.join(iconLibsDir, file), 'utf8'));
      const items = normalizeExcalidrawLib(raw);
      await upsertCategory(col, category, items);
      console.log(`Seeded "${category}" (${file}): ${items.length} items`);
      total += items.length;
    }
  }

  console.log(`Done! Total library items stored in MongoDB: ${total}`);
  await closeDb();
}

seed().catch(async (err) => {
  console.error('Seed failed:', err);
  await closeDb();
  process.exit(1);
});
