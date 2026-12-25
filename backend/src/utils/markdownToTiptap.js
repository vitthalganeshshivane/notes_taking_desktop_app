/**
 * Converts Markdown (headings, lists, tasks, code blocks, tables, blockquotes,
 * horizontal rules, and inline bold/italic/strike/code/links) into Tiptap v3
 * ProseMirror JSON so notes created/updated via MCP render as rich text.
 */

export function parseInlineMarks(text) {
  const input = String(text || '');
  if (!input) return [];

  const nodes = [];
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;

  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      nodes.push({ type: 'text', text: input.slice(lastIndex, match.index) });
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({
        type: 'text',
        text: token.slice(1, -1),
        marks: [{ type: 'code' }]
      });
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push({
        type: 'text',
        text: token.slice(2, -2),
        marks: [{ type: 'bold' }]
      });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push({
        type: 'text',
        text: token.slice(2, -2),
        marks: [{ type: 'strike' }]
      });
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push({
        type: 'text',
        text: token.slice(1, -1),
        marks: [{ type: 'italic' }]
      });
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        nodes.push({
          type: 'text',
          text: linkMatch[1],
          marks: [{ type: 'link', attrs: { href: linkMatch[2], target: '_blank' } }]
        });
      } else {
        nodes.push({ type: 'text', text: token });
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < input.length) {
    nodes.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return nodes;
}

function makeParagraph(text) {
  const inline = parseInlineMarks(text);
  return inline.length > 0 ? { type: 'paragraph', content: inline } : { type: 'paragraph' };
}

function isTableSeparator(line) {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

export function markdownToTiptapDoc(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const content = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim() || null;
      i++;
      const codeLines = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) i++;
      const codeText = codeLines.join('\n');
      content.push({
        type: 'codeBlock',
        ...(language ? { attrs: { language } } : {}),
        ...(codeText ? { content: [{ type: 'text', text: codeText }] } : {})
      });
      continue;
    }

    // Horizontal rule
    if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    // Headings # .. ###
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length, 3);
      const inline = parseInlineMarks(headingMatch[2].trim());
      content.push({
        type: 'heading',
        attrs: { level },
        ...(inline.length > 0 ? { content: inline } : {})
      });
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(lines[i]);
      i += 2; // skip header + separator
      const rows = [];
      rows.push({
        type: 'tableRow',
        content: headers.map((cell) => ({
          type: 'tableHeader',
          content: [makeParagraph(cell)]
        }))
      });
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        const cells = splitTableRow(lines[i]);
        rows.push({
          type: 'tableRow',
          content: headers.map((_, idx) => ({
            type: 'tableCell',
            content: [makeParagraph(cells[idx] ?? '')]
          }))
        });
        i++;
      }
      content.push({ type: 'table', content: rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteParagraphs = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        const qText = lines[i].trim().replace(/^>\s?/, '');
        quoteParagraphs.push(makeParagraph(qText));
        i++;
      }
      content.push({
        type: 'blockquote',
        content: quoteParagraphs.length > 0 ? quoteParagraphs : [{ type: 'paragraph' }]
      });
      continue;
    }

    // Task list (- [ ] or - [x])
    if (/^[-*+]\s+\[([ xX])\]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length) {
        const m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push({
          type: 'taskItem',
          attrs: { checked: m[1].toLowerCase() === 'x' },
          content: [makeParagraph(m[2])]
        });
        i++;
      }
      content.push({ type: 'taskList', content: items });
      continue;
    }

    // Bullet list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length) {
        const m = /^\s*[-*+]\s+(.*)$/.exec(lines[i]);
        if (!m || /^\[([ xX])\]\s+/.test(m[1])) break;
        items.push({
          type: 'listItem',
          content: [makeParagraph(m[1])]
        });
        i++;
      }
      content.push({ type: 'bulletList', content: items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length) {
        const m = /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push({
          type: 'listItem',
          content: [makeParagraph(m[1])]
        });
        i++;
      }
      content.push({ type: 'orderedList', content: items });
      continue;
    }

    // Regular paragraph (combine contiguous plain lines)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        /^(\*{3,}|-{3,}|_{3,})$/.test(curTrim) ||
        /^#{1,6}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curTrim);
      i++;
    }
    content.push(makeParagraph(paraLines.join(' ')));
  }

  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }]
  };
}

export function markdownToTiptapJson(markdown) {
  return JSON.stringify(markdownToTiptapDoc(markdown));
}
