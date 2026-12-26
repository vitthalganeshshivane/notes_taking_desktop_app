import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType
} from 'docx';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let cachedIconPromise = null;

function loadAppIcon() {
  if (!cachedIconPromise) {
    cachedIconPromise = (async () => {
      try {
        const res = await fetch('./icon.png');
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const dataUrl = `data:image/png;base64,${btoa(bin)}`;
        return { bytes, dataUrl };
      } catch {
        return null;
      }
    })();
  }
  return cachedIconPromise;
}

export async function exportNoteToPdf({ title, html, tags = [], updatedAt }) {
  const icon = await loadAppIcon();
  const safeTitle = escapeHtml(title || 'Untitled');
  const dateStr = updatedAt ? new Date(updatedAt).toLocaleString() : '';
  const tagText = tags.map((t) => `#${escapeHtml(t.name)}`).join('  ');
  const metaParts = [dateStr, tagText].filter(Boolean).join('  ·  ');

  const docHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 20mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 11pt;
      line-height: 1.6;
      color: #111827;
      background: #ffffff;
    }
    .doc-title {
      font-size: 24pt;
      font-weight: 700;
      line-height: 1.2;
      letter-spacing: -0.02em;
      color: #111827;
      margin: 0 0 6px 0;
    }
    .doc-meta {
      font-size: 9pt;
      color: #6b7280;
      margin: 0 0 18px 0;
      padding-bottom: 12px;
      border-bottom: 1px solid #e5e7eb;
    }
    h1 { font-size: 18pt; font-weight: 700; margin: 18px 0 8px; color: #111827; break-after: avoid; }
    h2 { font-size: 14.5pt; font-weight: 650; margin: 15px 0 6px; color: #1f2937; break-after: avoid; }
    h3 { font-size: 12pt; font-weight: 600; margin: 12px 0 4px; color: #374151; break-after: avoid; }
    p { margin: 0 0 8px 0; }
    a { color: #007aff; text-decoration: underline; }
    ul, ol { margin: 4px 0 10px 0; padding-left: 22px; }
    li { margin: 3px 0; }
    ul[data-type="taskList"] {
      list-style: none;
      padding-left: 2px;
    }
    ul[data-type="taskList"] li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 4px 0;
    }
    ul[data-type="taskList"] li > label {
      display: inline-flex;
      align-items: center;
      margin-top: 3px;
    }
    ul[data-type="taskList"] li > div {
      flex: 1;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 9.5pt;
      background: #f1f5f9;
      color: #0f172a;
      padding: 1px 5px;
      border-radius: 4px;
    }
    pre {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 9.5pt;
      line-height: 1.5;
      background: #f6f8fa;
      color: #111827;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 10px 12px;
      margin: 10px 0;
      white-space: pre-wrap;
      word-break: break-word;
      break-inside: avoid;
    }
    pre code {
      background: transparent;
      padding: 0;
      border-radius: 0;
    }
    blockquote {
      margin: 10px 0;
      padding: 6px 14px;
      border-left: 3px solid #007aff;
      background: #f8fafc;
      color: #374151;
      break-inside: avoid;
    }
    hr {
      border: none;
      border-top: 1px solid #e5e7eb;
      margin: 14px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0;
      font-size: 10pt;
      break-inside: avoid;
    }
    th, td {
      border: 1px solid #d1d5db;
      padding: 6px 9px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f3f4f6;
      font-weight: 600;
      color: #111827;
    }
    img {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      margin: 8px 0;
      break-inside: avoid;
    }
    .doc-colophon {
      margin-top: 28px;
      padding-top: 10px;
      border-top: 1px solid #e5e7eb;
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 8.5pt;
      color: #9ca3af;
      break-inside: avoid;
    }
    .doc-colophon img {
      width: 15px;
      height: 15px;
      border-radius: 4px;
      margin: 0;
      opacity: 0.88;
    }
    .doc-colophon strong {
      color: #6b7280;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <h1 class="doc-title">${safeTitle}</h1>
  ${metaParts ? `<div class="doc-meta">${metaParts}</div>` : ''}
  <div class="doc-body">${html || ''}</div>
  <div class="doc-colophon">
    ${icon?.dataUrl ? `<img src="${icon.dataUrl}" alt="" />` : ''}
    <span><strong>Notes &amp; Whiteboards</strong> &middot; Created by Vitthal Ganesh Shivane</span>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win.document;
  doc.open();
  doc.write(docHtml);
  doc.close();

  const triggerPrint = () => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  };

  if (doc.readyState === 'complete') {
    setTimeout(triggerPrint, 120);
  } else {
    iframe.onload = () => setTimeout(triggerPrint, 120);
  }
}

// --- Tiptap JSON -> Word (.docx) ---
function normalizeHexColor(val) {
  if (!val || typeof val !== 'string') return undefined;
  const hex = val.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return hex.toUpperCase();
  return undefined;
}

function mapAlignment(align) {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  if (align === 'justify') return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}

function buildInlineRuns(nodes = [], inherited = {}) {
  const runs = [];
  for (const node of nodes) {
    if (!node) continue;
    if (node.type === 'hardBreak') {
      runs.push(new TextRun({ break: 1 }));
      continue;
    }
    if (node.type !== 'text') continue;

    const marks = node.marks || [];
    let bold = Boolean(inherited.bold);
    let italics = Boolean(inherited.italics);
    let strike = false;
    let underline = false;
    let isCode = false;
    let color = inherited.color;
    let highlightHex;
    let linkHref = null;

    for (const m of marks) {
      if (m.type === 'bold') bold = true;
      if (m.type === 'italic') italics = true;
      if (m.type === 'strike') strike = true;
      if (m.type === 'underline') underline = true;
      if (m.type === 'code') isCode = true;
      if (m.type === 'textStyle' && m.attrs?.color) {
        color = normalizeHexColor(m.attrs.color) || color;
      }
      if (m.type === 'highlight' && m.attrs?.color) {
        highlightHex = normalizeHexColor(m.attrs.color);
      }
      if (m.type === 'link' && m.attrs?.href) {
        linkHref = m.attrs.href;
      }
    }

    const run = new TextRun({
      text: node.text || '',
      bold,
      italics,
      strike,
      underline: underline || linkHref ? { type: UnderlineType.SINGLE } : undefined,
      font: isCode ? 'Consolas' : 'Segoe UI',
      size: isCode ? 19 : inherited.size || 22,
      color: linkHref ? '007AFF' : color || (isCode ? '0F172A' : '111827'),
      shading: isCode
        ? { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' }
        : highlightHex
          ? { type: ShadingType.CLEAR, fill: highlightHex, color: 'auto' }
          : undefined
    });

    if (linkHref) {
      runs.push(new ExternalHyperlink({ link: linkHref, children: [run] }));
    } else {
      runs.push(run);
    }
  }
  return runs;
}

function dataUrlToUint8Array(src) {
  const m = /^data:image\/(png|jpeg|jpg|gif|webp);base64,(.+)$/i.exec(src || '');
  if (!m) return null;
  const rawType = m[1].toLowerCase();
  const type = rawType === 'jpg' ? 'jpeg' : rawType === 'webp' ? 'png' : rawType;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, type };
}

function convertListNodes(listNode, ordered, depth = 0) {
  const out = [];
  const items = listNode.content || [];
  for (const item of items) {
    const children = item.content || [];
    let firstParaHandled = false;
    for (const child of children) {
      if (child.type === 'paragraph') {
        const runs = buildInlineRuns(child.content || []);
        out.push(
          new Paragraph({
            children: runs,
            ...(ordered
              ? { numbering: { reference: 'notes-ordered', level: Math.min(depth, 4) } }
              : { bullet: { level: Math.min(depth, 4) } }),
            spacing: { after: 80, line: 312 }
          })
        );
        firstParaHandled = true;
      } else if (child.type === 'bulletList') {
        out.push(...convertListNodes(child, false, depth + 1));
      } else if (child.type === 'orderedList') {
        out.push(...convertListNodes(child, true, depth + 1));
      }
    }
    if (!firstParaHandled) {
      out.push(new Paragraph({ text: '', bullet: ordered ? undefined : { level: Math.min(depth, 4) } }));
    }
  }
  return out;
}

function convertTaskList(taskListNode, depth = 0) {
  const out = [];
  for (const item of taskListNode.content || []) {
    const checked = Boolean(item.attrs?.checked);
    const prefix = checked ? '☑  ' : '☐  ';
    for (const child of item.content || []) {
      if (child.type === 'paragraph') {
        out.push(
          new Paragraph({
            children: [
              new TextRun({ text: prefix, font: 'Segoe UI Symbol', size: 22, color: checked ? '007AFF' : '6B7280' }),
              ...buildInlineRuns(child.content || [], checked ? { color: '6B7280' } : {})
            ],
            indent: { left: 360 * (depth + 1) },
            spacing: { after: 80, line: 312 }
          })
        );
      } else if (child.type === 'taskList') {
        out.push(...convertTaskList(child, depth + 1));
      }
    }
  }
  return out;
}

function convertBlockNodes(nodes = []) {
  const out = [];
  for (const node of nodes) {
    if (!node) continue;

    if (node.type === 'heading') {
      const level = node.attrs?.level || 1;
      const headingMap = {
        1: HeadingLevel.HEADING_1,
        2: HeadingLevel.HEADING_2,
        3: HeadingLevel.HEADING_3
      };
      const sizeMap = { 1: 36, 2: 29, 3: 24 };
      out.push(
        new Paragraph({
          heading: headingMap[level] || HeadingLevel.HEADING_1,
          alignment: mapAlignment(node.attrs?.textAlign),
          keepNext: true,
          spacing: { before: 240, after: 100 },
          children: buildInlineRuns(node.content || [], { bold: true, size: sizeMap[level] || 28 })
        })
      );
      continue;
    }

    if (node.type === 'paragraph') {
      out.push(
        new Paragraph({
          alignment: mapAlignment(node.attrs?.textAlign),
          spacing: { after: 120, line: 320 },
          children: buildInlineRuns(node.content || [])
        })
      );
      continue;
    }

    if (node.type === 'bulletList') {
      out.push(...convertListNodes(node, false, 0));
      continue;
    }

    if (node.type === 'orderedList') {
      out.push(...convertListNodes(node, true, 0));
      continue;
    }

    if (node.type === 'taskList') {
      out.push(...convertTaskList(node, 0));
      continue;
    }

    if (node.type === 'blockquote') {
      const inner = convertBlockNodes(node.content || []);
      for (const child of node.content || []) {
        if (child.type === 'paragraph') {
          out.push(
            new Paragraph({
              children: buildInlineRuns(child.content || [], { italics: true, color: '374151' }),
              indent: { left: 360 },
              shading: { type: ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' },
              border: {
                left: { style: BorderStyle.SINGLE, size: 18, color: '007AFF', space: 10 }
              },
              spacing: { before: 80, after: 100, line: 312 }
            })
          );
        }
      }
      if ((node.content || []).length === 0 && inner.length === 0) {
        out.push(new Paragraph({ text: '' }));
      }
      continue;
    }

    if (node.type === 'codeBlock') {
      const rawText = (node.content || []).map((c) => c.text || '').join('');
      const lines = rawText.split('\n');
      const runs = [];
      lines.forEach((line, idx) => {
        runs.push(new TextRun({ text: line || ' ', font: 'Consolas', size: 19, color: '111827' }));
        if (idx < lines.length - 1) runs.push(new TextRun({ break: 1 }));
      });
      out.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  shading: { type: ShadingType.CLEAR, fill: 'F6F8FA', color: 'auto' },
                  margins: { top: 120, bottom: 120, left: 160, right: 160 },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB' },
                    left: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB' }
                  },
                  children: [new Paragraph({ children: runs, spacing: { line: 276 } })]
                })
              ]
            })
          ]
        })
      );
      out.push(new Paragraph({ text: '', spacing: { after: 80 } }));
      continue;
    }

    if (node.type === 'horizontalRule') {
      out.push(
        new Paragraph({
          text: '',
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'E5E7EB', space: 6 } },
          spacing: { before: 120, after: 140 }
        })
      );
      continue;
    }

    if (node.type === 'table') {
      const tableRows = (node.content || []).map((rowNode) => {
        const cells = (rowNode.content || []).map((cellNode) => {
          const isHeader = cellNode.type === 'tableHeader';
          const cellParas = (cellNode.content || []).map(
            (p) =>
              new Paragraph({
                children: buildInlineRuns(p.content || [], isHeader ? { bold: true, size: 20 } : { size: 20 }),
                spacing: { after: 40 }
              })
          );
          return new TableCell({
            shading: isHeader ? { type: ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' } : undefined,
            margins: { top: 90, bottom: 90, left: 120, right: 120 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
              left: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
              right: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' }
            },
            children: cellParas.length > 0 ? cellParas : [new Paragraph({ text: '' })]
          });
        });
        return new TableRow({ children: cells });
      });

      if (tableRows.length > 0) {
        out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: tableRows }));
        out.push(new Paragraph({ text: '', spacing: { after: 100 } }));
      }
      continue;
    }

    if (node.type === 'image' && node.attrs?.src) {
      const decoded = dataUrlToUint8Array(node.attrs.src);
      if (decoded) {
        out.push(
          new Paragraph({
            spacing: { before: 80, after: 120 },
            children: [
              new ImageRun({
                data: decoded.bytes,
                type: decoded.type === 'png' || decoded.type === 'gif' || decoded.type === 'jpeg' ? decoded.type : 'png',
                transformation: { width: 480, height: 300 }
              })
            ]
          })
        );
      }
    }
  }
  return out;
}

export async function buildDocxBlob({ title, tiptapJson, tags = [], updatedAt }) {
  const icon = await loadAppIcon();
  const dateStr = updatedAt ? new Date(updatedAt).toLocaleString() : '';
  const tagText = tags.map((t) => `#${t.name}`).join('  ');
  const metaParts = [dateStr, tagText].filter(Boolean).join('  ·  ');

  const children = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [new TextRun({ text: title || 'Untitled', bold: true, size: 48, font: 'Segoe UI', color: '111827' })]
    })
  ];

  if (metaParts) {
    children.push(
      new Paragraph({
        spacing: { after: 220 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'E5E7EB', space: 8 } },
        children: [new TextRun({ text: metaParts, size: 18, font: 'Segoe UI', color: '6B7280' })]
      })
    );
  }

  children.push(...convertBlockNodes(tiptapJson?.content || []));

  const footerChildren = [];
  if (icon?.bytes) {
    footerChildren.push(
      new ImageRun({
        data: icon.bytes,
        type: 'png',
        transformation: { width: 14, height: 14 }
      }),
      new TextRun({ text: '  ', size: 17, font: 'Segoe UI' })
    );
  }
  footerChildren.push(
    new TextRun({ text: 'Notes & Whiteboards', bold: true, size: 17, font: 'Segoe UI', color: '6B7280' }),
    new TextRun({ text: '  ·  Created by Vitthal Ganesh Shivane', size: 17, font: 'Segoe UI', color: '9CA3AF' })
  );

  const doc = new Document({
    numbering: {
      config: [
        {
          reference: 'notes-ordered',
          levels: [0, 1, 2, 3, 4].map((level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 240 } } }
          }))
        }
      ]
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 }
          }
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 6 } },
                children: footerChildren
              })
            ]
          })
        },
        children
      }
    ]
  });

  return await Packer.toBlob(doc);
}
