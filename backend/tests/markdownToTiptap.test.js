import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { markdownToTiptapDoc } from '../src/utils/markdownToTiptap.js';

describe('markdownToTiptapDoc', () => {
  it('converts headings, bold, inline code, code blocks, lists, hr, and tables', () => {
    const md = [
      '## 6. Quick Revision Summary',
      '',
      '- **IaaS** = virtual hardware',
      '- `portal.azure.com` -> *All services*',
      '',
      '1. Click **Create repository**.',
      '',
      '```powershell',
      'git init',
      'git push -u origin main',
      '```',
      '',
      '---',
      '',
      '| Service | Type |',
      '| --- | --- |',
      '| EC2 | IaaS |'
    ].join('\n');

    const doc = markdownToTiptapDoc(md);
    assert.equal(doc.type, 'doc');
    assert.equal(doc.content[0].type, 'heading');
    assert.equal(doc.content[0].attrs.level, 2);
    assert.equal(doc.content[1].type, 'bulletList');
    assert.equal(doc.content[1].content[0].content[0].content[0].marks[0].type, 'bold');
    assert.equal(doc.content[2].type, 'orderedList');
    assert.equal(doc.content[3].type, 'codeBlock');
    assert.equal(doc.content[3].attrs.language, 'powershell');
    assert.equal(doc.content[4].type, 'horizontalRule');
    assert.equal(doc.content[5].type, 'table');
    assert.equal(doc.content[5].content.length, 2);
  });
});
