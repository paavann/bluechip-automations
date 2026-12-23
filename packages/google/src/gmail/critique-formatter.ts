const LABEL_PREFIX_PATTERN =
  /^(Recommended direction|Recommended action|What you should clarify|The objective|Your next step|Your current headline is):\s*(.*)$/i;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cleanMarkdownForPlainEmail(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (isMarkdownSeparatorRow(trimmed)) continue;

    const cells = parsePipeTableRow(trimmed);
    if (cells) {
      out.push(cells.join('\t'));
      continue;
    }

    const cleaned = rawLine
      .replace(/^#{1,4}\s+(.+)$/, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .replace(/_(.+?)_/g, '$1')
      .replace(/`(.+?)`/g, '$1')
      .replace(/^(\s*)[*-]\s+/, '$1• ');

    out.push(cleaned);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function formatCritiqueAsHtml(rawCritique: string): string {
  const lines = rawCritique.replace(/\r\n/g, '\n').split('\n');
  const htmlChunks: string[] = [];
  let activeListTag: 'ul' | 'ol' | null = null;
  let tableRows: string[][] = [];
  let currentMainSection = 0;

  const closeList = (): void => {
    if (activeListTag) {
      htmlChunks.push(`</${activeListTag}>`);
      activeListTag = null;
    }
  };

  const openList = (tag: 'ul' | 'ol'): void => {
    if (activeListTag && activeListTag !== tag) {
      closeList();
    }
    if (!activeListTag) {
      htmlChunks.push(`<${tag} style="margin:6px 0 12px 20px;padding:0;">`);
      activeListTag = tag;
    }
  };

  const flushTable = (): void => {
    if (tableRows.length === 0) return;
    htmlChunks.push(renderHtmlTable(tableRows));
    tableRows = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      flushTable();
      continue;
    }

    if (isMarkdownSeparatorRow(trimmed)) {
      continue;
    }

    const tableCells = parseTableRow(trimmed);
    if (tableCells) {
      closeList();
      tableRows.push(tableCells);
      continue;
    }
    flushTable();

    const plainLine = stripSurroundingHeadingSyntax(trimmed);

    const targetMatch = plainLine.match(/^Target Positioning:\s*(.+)$/i);
    if (targetMatch?.[1]) {
      closeList();
      htmlChunks.push(
        `<p style="margin:12px 0 10px;font-size:15px;line-height:1.45;color:#111827;"><strong>Target Positioning:</strong> ${formatInlineText(targetMatch[1])}</p>`
      );
      continue;
    }

    const numMatch = plainLine.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch?.[1] && isMainSectionHeading(Number(numMatch[1]), plainLine, currentMainSection)) {
      closeList();
      currentMainSection = Number(numMatch[1]);
      htmlChunks.push(
        `<h3 style="margin:20px 0 8px;font-size:15px;font-weight:700;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:4px;">${escapeHtml(plainLine)}</h3>`
      );
      continue;
    }

    if (numMatch?.[2] && currentMainSection >= 4) {
      openList('ol');
      htmlChunks.push(`<li style="margin:4px 0;">${formatInlineText(numMatch[2])}</li>`);
      continue;
    }

    if (/^(Issue\s+\d+|[A-F])\.\s+|^Issue\s+\d+\s*[:.—-]\s+/i.test(plainLine)) {
      closeList();
      htmlChunks.push(
        `<h4 style="margin:14px 0 6px;font-size:14px;font-weight:700;color:#111827;">${escapeHtml(plainLine)}</h4>`
      );
      continue;
    }

    if (/^[•*-]\s+/.test(trimmed)) {
      openList('ul');
      const itemContent = trimmed.replace(/^[•*-]\s+/, '');
      htmlChunks.push(`<li style="margin:4px 0;">${formatInlineText(itemContent)}</li>`);
      continue;
    }

    closeList();

    if (/^This is a qualitative review of the CV/i.test(plainLine)) {
      htmlChunks.push(
        `<p style="margin:8px 0 14px;font-size:12px;color:#4b5563;font-style:italic;">${formatInlineText(plainLine)}</p>`
      );
      continue;
    }

    const labelMatch = plainLine.match(LABEL_PREFIX_PATTERN);
    if (labelMatch?.[1]) {
      const rest = labelMatch[2] ? ` ${formatInlineText(labelMatch[2])}` : '';
      htmlChunks.push(
        `<p style="margin:10px 0 6px;"><strong>${escapeHtml(labelMatch[1])}:</strong>${rest}</p>`
      );
      continue;
    }

    htmlChunks.push(`<p style="margin:8px 0;">${formatInlineText(trimmed)}</p>`);
  }

  closeList();
  flushTable();
  return htmlChunks.join('\n');
}

function isMainSectionHeading(num: number, plainLine: string, currentSection: number): boolean {
  if (num === currentSection + 1 && currentSection < 5) {
    return true;
  }
  return /^\d+\.\s+(Overall Resume|The Five Biggest|Additional Improvements|What I Would Prioritize|My Final Recommendation)/i.test(
    plainLine
  );
}

function renderHtmlTable(rows: string[][]): string {
  const [header, ...body] = rows;
  if (!header) return '';

  const thCells = header
    .map(
      (cell) =>
        `<th style="text-align:left;padding:8px 10px;border:1px solid #d1d5db;background:#f3f4f6;font-weight:700;color:#111827;">${formatInlineText(cell)}</th>`
    )
    .join('');

  const bodyRows = body
    .map((row) => {
      const tds = row
        .map(
          (cell) =>
            `<td style="padding:7px 10px;border:1px solid #d1d5db;vertical-align:top;">${formatInlineText(cell)}</td>`
        )
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');

  return `<table style="border-collapse:collapse;width:100%;margin:10px 0 12px;font-size:13px;color:#1f2937;"><thead><tr>${thCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
}

function parseTableRow(line: string): string[] | null {
  const pipeCells = parsePipeTableRow(line);
  if (pipeCells) return pipeCells;

  if (line.includes('\t')) {
    const tabCells = line
      .split('\t')
      .map((cell) => cell.trim())
      .filter((cell) => cell.length > 0);
    if (tabCells.length >= 2) return tabCells;
  }

  return null;
}

function parsePipeTableRow(line: string): string[] | null {
  if (!line.startsWith('|') || !line.endsWith('|')) return null;
  const cells = line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
  return cells.length >= 2 ? cells : null;
}

function isMarkdownSeparatorRow(line: string): boolean {
  if (!line.includes('|')) return false;
  const cells = line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function stripSurroundingHeadingSyntax(line: string): string {
  return line
    .replace(/^#{1,4}\s+/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .trim();
}

function formatInlineText(text: string): string {
  const escaped = escapeHtml(text.replace(/`([^`]+)`/g, '$1'));
  return escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}
