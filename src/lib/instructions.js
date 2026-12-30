// Installation instructions are stored as a small, deliberately restricted
// Markdown subset. Nothing here ever passes author HTML through: every block
// and inline construct is rebuilt from escaped text, so the `{@html}` output
// used by the detail page is safe by construction. Links accept only
// http/https, images accept only uploaded screenshot tokens (`img:<id>`), and
// the token id is limited to characters that are safe in a URL attribute.
//
// Supported: headings (# to ####), paragraphs (single newlines become <br> so
// older plain-text instructions keep their layout), **bold**, *italic* (_ _),
// `inline code`, fenced code blocks, bullet and numbered lists (nested by
// indentation), > quotes, --- rules, [links](https://…), and ![alt](img:ID)
// screenshots. Tables and raw HTML are intentionally not supported.

export const MAX_INSTRUCTION_LENGTH = 12000;

const IMAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const IMAGE_TOKEN_PATTERN = /^img:([A-Za-z0-9_-]{1,64})$/;
const IMAGE_LINE_PATTERN = /^!\[([^\]\n]*)\]\(img:([A-Za-z0-9_-]{1,64})\)$/;
const LIST_ITEM_PATTERN = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HEADING_PATTERN = /^(#{1,4})\s+(.*)$/;
const RULE_PATTERN = /^(-{3,}|\*{3,}|_{3,})$/;

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

export function parseInstructionImageToken(target) {
  if (typeof target !== 'string') return '';
  const match = IMAGE_TOKEN_PATTERN.exec(target.trim());
  return match ? match[1] : '';
}

export function isValidInstructionImageId(value) {
  return typeof value === 'string' && IMAGE_ID_PATTERN.test(value);
}

export function instructionImageToken(imageId) {
  return `img:${imageId}`;
}

export function instructionImageUrl(productId, imageId) {
  return `/api/products/${encodeURIComponent(String(productId ?? ''))}/instructions/${encodeURIComponent(String(imageId ?? ''))}`;
}

// Screenshot ids referenced by a set of instructions, in document order and
// without duplicates. The server uses it to reject tokens that would never
// resolve, and the detail view uses it to report removed screenshots.
export function extractInstructionImageIds(text) {
  const ids = [];
  const seen = new Set();
  const pattern = /!\[[^\]\n]*\]\(img:([A-Za-z0-9_-]{1,64})\)/g;
  for (const match of String(text ?? '').matchAll(pattern)) {
    if (seen.has(match[1])) continue;
    seen.add(match[1]);
    ids.push(match[1]);
  }
  return ids;
}

function safeHttpUrl(raw) {
  const candidate = String(raw ?? '').trim();
  if (!candidate) return null;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url.toString();
}

function renderImage(imageId, alt, context) {
  if (Array.isArray(context.imageIds) && !context.imageIds.includes(imageId)) {
    return '<span class="instruction-image-missing">Screenshot removed</span>';
  }
  const src = instructionImageUrl(context.productId, imageId);
  return `<img class="instruction-image" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">`;
}

function italicEnd(text, start, marker) {
  for (let index = start + 1; index < text.length; index += 1) {
    if (text[index] !== marker) continue;
    const before = text[index - 1];
    const after = text[index + 1];
    if (!before || before === ' ' || before === '\n' || before === marker) continue;
    // Underscores inside identifiers (snake_case_names) are not emphasis.
    if (marker === '_' && after && /[A-Za-z0-9_]/.test(after)) continue;
    return index;
  }
  return -1;
}

function renderInline(text, context) {
  let html = '';
  let literal = '';
  let index = 0;

  const flushLiteral = () => {
    if (!literal) return;
    html += escapeHtml(literal);
    literal = '';
  };

  while (index < text.length) {
    const character = text[index];
    const rest = text.slice(index);

    if (character === '\n') {
      flushLiteral();
      html += '<br>';
      index += 1;
      continue;
    }

    if (character === '`') {
      const code = /^`([^`\n]+)`/.exec(rest);
      if (code) {
        flushLiteral();
        html += `<code>${escapeHtml(code[1])}</code>`;
        index += code[0].length;
        continue;
      }
    }

    if (character === '!' && text[index + 1] === '[') {
      const image = /^!\[([^\]\n]*)\]\(([^()\s]+)\)/.exec(rest);
      if (image) {
        const imageId = parseInstructionImageToken(image[2]);
        flushLiteral();
        // Only uploaded screenshots are rendered; any other image target stays
        // visible as literal text so the author can see what was not accepted.
        html += imageId ? renderImage(imageId, image[1], context) : escapeHtml(image[0]);
        index += image[0].length;
        continue;
      }
    }

    if (character === '[') {
      const link = /^\[([^\]\n]*)\]\(([^()\s]+)\)/.exec(rest);
      const href = link ? safeHttpUrl(link[2]) : null;
      if (link && href !== null) {
        flushLiteral();
        html += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${renderInline(link[1], context)}</a>`;
        index += link[0].length;
        continue;
      }
    }

    if (text.startsWith('**', index) || text.startsWith('__', index)) {
      const marker = text.slice(index, index + 2);
      const end = text.indexOf(marker, index + 2);
      const inner = end > index + 2 ? text.slice(index + 2, end) : '';
      if (inner && !inner.includes('\n')) {
        flushLiteral();
        html += `<strong>${renderInline(inner, context)}</strong>`;
        index = end + 2;
        continue;
      }
    }

    if (character === '*' || character === '_') {
      const end = italicEnd(text, index, character);
      if (end > index + 1) {
        flushLiteral();
        html += `<em>${renderInline(text.slice(index + 1, end), context)}</em>`;
        index = end + 1;
        continue;
      }
    }

    literal += character;
    index += 1;
  }

  flushLiteral();
  return html;
}

function indentWidth(value) {
  return value.replace(/\t/g, '  ').length;
}

function renderParagraph(raw, context) {
  const lines = raw.split('\n').filter((line) => line.trim());
  if (lines.length && lines.every((line) => IMAGE_LINE_PATTERN.test(line.trim()))) {
    return lines.map((line) => {
      const [, alt, imageId] = IMAGE_LINE_PATTERN.exec(line.trim());
      const caption = alt.trim() ? `<figcaption>${renderInline(alt.trim(), context)}</figcaption>` : '';
      return `<figure class="instruction-figure">${renderImage(imageId, alt, context)}${caption}</figure>`;
    }).join('');
  }
  return `<p>${renderInline(raw.replace(/\s+$/, ''), context)}</p>`;
}

function renderList(lines, start, context) {
  const first = LIST_ITEM_PATTERN.exec(lines[start]);
  const baseIndent = indentWidth(first[1]);
  const ordered = Boolean(/\d/.test(first[2]));
  const items = [];
  let index = start;

  while (index < lines.length) {
    const line = lines[index];
    const match = LIST_ITEM_PATTERN.exec(line);
    if (!match) break;
    const indent = indentWidth(match[1]);
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      const nested = renderList(lines, index, context);
      if (!items.length) break;
      items[items.length - 1].children.push(nested.html);
      index = nested.next;
      continue;
    }
    if (Boolean(/\d/.test(match[2])) !== ordered) break;

    const item = { content: match[3], children: [] };
    items.push(item);
    index += 1;

    // Indented non-list lines continue the item; anything unindented ends it.
    while (index < lines.length) {
      const raw = lines[index];
      const trimmed = raw.trim();
      if (!trimmed) break;
      if (LIST_ITEM_PATTERN.test(raw) || HEADING_PATTERN.test(trimmed) || RULE_PATTERN.test(trimmed) || trimmed.startsWith('>') || trimmed.startsWith('```')) break;
      if (indentWidth(raw) <= baseIndent) break;
      item.content += `\n${trimmed}`;
      index += 1;
    }
  }

  const tag = ordered ? 'ol' : 'ul';
  // A numbered list that resumes after a code block or paragraph keeps its
  // original numbers instead of restarting at one.
  const firstNumber = ordered ? Number.parseInt(first[2], 10) : 1;
  const startAttribute = Number.isFinite(firstNumber) && firstNumber > 1 ? ` start="${firstNumber}"` : '';
  const html = `<${tag}${startAttribute}>${items.map((item) => `<li>${renderInline(item.content, context)}${item.children.join('')}</li>`).join('')}</${tag}>`;
  return { html, next: index };
}

function renderBlocks(text, context) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let index = 0;

  const closeParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(renderParagraph(paragraph.join('\n'), context));
    paragraph = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      closeParagraph();
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push(`<pre class="instruction-code"><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    if (!trimmed) {
      closeParagraph();
      index += 1;
      continue;
    }

    const heading = HEADING_PATTERN.exec(trimmed);
    if (heading) {
      closeParagraph();
      // The product page already uses h1/h2, so instructions start at h3.
      const level = Math.min(6, heading[1].length + 2);
      blocks.push(`<h${level}>${renderInline(heading[2].trim(), context)}</h${level}>`);
      index += 1;
      continue;
    }

    if (RULE_PATTERN.test(trimmed)) {
      closeParagraph();
      blocks.push('<hr>');
      index += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      closeParagraph();
      const quoted = [];
      while (index < lines.length && lines[index].trim().startsWith('>')) {
        quoted.push(lines[index].trim().replace(/^>\s?/, ''));
        index += 1;
      }
      blocks.push(`<blockquote>${renderBlocks(quoted.join('\n'), context)}</blockquote>`);
      continue;
    }

    if (LIST_ITEM_PATTERN.test(line)) {
      closeParagraph();
      const list = renderList(lines, index, context);
      blocks.push(list.html);
      index = list.next;
      continue;
    }

    paragraph.push(line);
    index += 1;
  }

  closeParagraph();
  return blocks.join('');
}

// Turns stored instructions into HTML. `imageIds` is the list of screenshots the
// product currently has: pass it to report removed screenshots, or null when the
// caller has no image list (for example the demo catalogue).
export function renderInstructions(text, options = {}) {
  const context = {
    productId: options.productId ?? '',
    imageIds: Array.isArray(options.imageIds) ? options.imageIds.map(String) : null
  };
  return renderBlocks(String(text ?? ''), context);
}
