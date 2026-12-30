import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractInstructionImageIds,
  instructionImageToken,
  instructionImageUrl,
  isValidInstructionImageId,
  MAX_INSTRUCTION_LENGTH,
  parseInstructionImageTarget,
  parseInstructionImageToken,
  renderInstructions
} from '../src/lib/instructions.js';
import { normalizeProductMetadata, MetadataValidationError } from '../src/lib/server/product-metadata.js';

test('plain text keeps its line breaks, exactly like the old pre-wrap display', () => {
  assert.equal(renderInstructions('Step one\nStep two'), '<p>Step one<br>Step two</p>');
  assert.equal(renderInstructions('Line one\n\nLine two'), '<p>Line one</p><p>Line two</p>');
  assert.equal(renderInstructions(''), '');
  assert.equal(renderInstructions(null), '');
});

test('author text is always escaped, never passed through as HTML', () => {
  assert.equal(renderInstructions('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(renderInstructions('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(renderInstructions('5 < 6 & 7 > 4 "quoted" \'single\''),
    '<p>5 &lt; 6 &amp; 7 &gt; 4 &quot;quoted&quot; &#39;single&#39;</p>');
});

test('headings, rules, quotes and fenced code blocks render as blocks', () => {
  assert.equal(renderInstructions('# Title'), '<h3>Title</h3>');
  assert.equal(renderInstructions('## Title'), '<h4>Title</h4>');
  assert.equal(renderInstructions('### Title'), '<h5>Title</h5>');
  assert.equal(renderInstructions('#### Title'), '<h6>Title</h6>');
  assert.equal(renderInstructions('##### Too deep'), '<p>##### Too deep</p>');
  assert.equal(renderInstructions('---'), '<hr>');
  assert.equal(renderInstructions('> quoted'), '<blockquote><p>quoted</p></blockquote>');
  assert.equal(renderInstructions('```\nC:\\Toontrack\\EZDrummer\n```'),
    '<pre class="instruction-code"><code>C:\\Toontrack\\EZDrummer</code></pre>');
  // Code blocks are literal: markdown inside them is not interpreted or HTML-decoded twice.
  assert.equal(renderInstructions('```\n**not bold** <tag>\n```'),
    '<pre class="instruction-code"><code>**not bold** &lt;tag&gt;</code></pre>');
  // An unclosed fence still closes at the end of the text.
  assert.equal(renderInstructions('```\nabc'), '<pre class="instruction-code"><code>abc</code></pre>');
});

test('inline emphasis, code and links are supported', () => {
  assert.equal(renderInstructions('This is **bold** text'), '<p>This is <strong>bold</strong> text</p>');
  assert.equal(renderInstructions('This is *italic* text'), '<p>This is <em>italic</em> text</p>');
  assert.equal(renderInstructions('This is _italic_ text'), '<p>This is <em>italic</em> text</p>');
  assert.equal(renderInstructions('Use `EZX3_Expansion` here'), '<p>Use <code>EZX3_Expansion</code> here</p>');
  assert.equal(renderInstructions('[Toontrack](https://www.toontrack.com/path?a=1&b=2)'),
    '<p><a href="https://www.toontrack.com/path?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Toontrack</a></p>');
  // Nested inline constructs survive inside bold and links.
  assert.equal(renderInstructions('**bold `code` here**'), '<p><strong>bold <code>code</code> here</strong></p>');
  // Words that merely contain markers stay literal.
  assert.equal(renderInstructions('snake_case_name stays'), '<p>snake_case_name stays</p>');
  assert.equal(renderInstructions('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
  assert.equal(renderInstructions('unmatched **marker'), '<p>unmatched **marker</p>');
  assert.equal(renderInstructions('C:\\Users\\*\\AppData'), '<p>C:\\Users\\*\\AppData</p>');
});

test('only http and https links are rendered; everything else stays literal', () => {
  assert.equal(renderInstructions('[click](javascript:alert(1))'), '<p>[click](javascript:alert(1))</p>');
  assert.equal(renderInstructions('[click](data:text/html,<script>)'), '<p>[click](data:text/html,&lt;script&gt;)</p>');
  assert.equal(renderInstructions('[click](https://user:secret@example.com/)'), '<p>[click](https://user:secret@example.com/)</p>');
  assert.equal(renderInstructions('[click](relative/path)'), '<p>[click](relative/path)</p>');
  assert.equal(renderInstructions('[click](ftp://example.com/file)'), '<p>[click](ftp://example.com/file)</p>');
  // A URL carrying encoded markup cannot break out of the href attribute.
  assert.equal(renderInstructions('[x](https://example.com/?q=%22%3E%3Cscript%3E)'),
    '<p><a href="https://example.com/?q=%22%3E%3Cscript%3E" target="_blank" rel="noopener noreferrer">x</a></p>');
});

test('bullet and numbered lists nest by indentation', () => {
  assert.equal(renderInstructions('- one\n- two'), '<ul><li>one</li><li>two</li></ul>');
  assert.equal(renderInstructions('1. one\n2. two'), '<ol><li>one</li><li>two</li></ol>');
  assert.equal(renderInstructions('- one\n  - nested\n- two'),
    '<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul>');
  assert.equal(renderInstructions('- one\n- two\n\nAfter'), '<ul><li>one</li><li>two</li></ul><p>After</p>');
  assert.equal(renderInstructions('- a **bold** item'), '<ul><li>a <strong>bold</strong> item</li></ul>');
  // Switching marker style starts a new list rather than merging them.
  assert.equal(renderInstructions('1. one\n- two'), '<ol><li>one</li></ol><ul><li>two</li></ul>');
  // A numbered list resuming after a code block keeps its numbers.
  assert.equal(renderInstructions('1. one\n2. two\n\n```\ncode\n```\n\n3. three'),
    '<ol><li>one</li><li>two</li></ol><pre class="instruction-code"><code>code</code></pre><ol start="3"><li>three</li></ol>');
});

test('screenshot tokens render as uploaded images, with alt text as a caption', () => {
  const productId = 'product-1';
  const imageId = '11111111-2222-3333-4444-555555555555';
  const src = `/api/products/product-1/instructions/${imageId}`;
  assert.equal(renderInstructions(`![The extracted pack](img:${imageId})`, { productId, imageIds: [imageId] }),
    `<figure class="instruction-figure"><span class="instruction-image-holder"><img class="instruction-image" src="${src}" alt="The extracted pack" data-image-key="0" loading="lazy" decoding="async"></span><figcaption>The extracted pack</figcaption></figure>`);
  // Mixed with text: the image stays inline in the paragraph.
  assert.equal(renderInstructions(`Move it here ![Shot](img:${imageId}) then restart.`, { productId, imageIds: [imageId] }),
    `<p>Move it here <img class="instruction-image" src="${src}" alt="Shot" data-image-key="0" loading="lazy" decoding="async"> then restart.</p>`);
  // No caption for an empty alt.
  assert.equal(renderInstructions(`![](img:${imageId})`, { productId, imageIds: [imageId] }),
    `<figure class="instruction-figure"><span class="instruction-image-holder"><img class="instruction-image" src="${src}" alt="" data-image-key="0" loading="lazy" decoding="async"></span></figure>`);
  // Alt text is escaped and token ids are URL-encoded.
  assert.equal(renderInstructions('![<b>shot</b>](img:abc_def-123)', { productId, imageIds: ['abc_def-123'] }),
    '<figure class="instruction-figure"><span class="instruction-image-holder"><img class="instruction-image" src="/api/products/product-1/instructions/abc_def-123" alt="&lt;b&gt;shot&lt;/b&gt;" data-image-key="0" loading="lazy" decoding="async"></span><figcaption>&lt;b&gt;shot&lt;/b&gt;</figcaption></figure>');
  // Keys follow document order, so the editor can rewrite the dragged token.
  assert.match(renderInstructions(`![a](img:one)\n\n![b](img:two)`, { productId, imageIds: ['one', 'two'] }),
    /data-image-key="0"[\s\S]*data-image-key="1"/);
});

test('screenshots can be shown narrower than the column without changing their ratio', () => {
  const productId = 'product-1';
  const imageId = 'abc123';
  const src = `/api/products/product-1/instructions/${imageId}`;
  // A standalone screenshot keeps its width on the holder so the caption and the
  // editor grip line up with the resized image.
  assert.equal(renderInstructions(`![Shot](img:${imageId}@45%)`, { productId, imageIds: [imageId] }),
    `<figure class="instruction-figure"><span class="instruction-image-holder" data-width="45" style="width:45%"><img class="instruction-image" src="${src}" alt="Shot" data-image-key="0" loading="lazy" decoding="async"></span><figcaption>Shot</figcaption></figure>`);
  // Inline screenshots carry the width on the image itself.
  assert.equal(renderInstructions(`Text ![Shot](img:${imageId}@30%) more`, { productId, imageIds: [imageId] }),
    `<p>Text <img class="instruction-image" src="${src}" alt="Shot" data-image-key="0" style="width:30%" loading="lazy" decoding="async"> more</p>`);
  // Full width needs no suffix and adds nothing to the markup.
  assert.match(renderInstructions(`![Shot](img:${imageId}@100%)`, { productId, imageIds: [imageId] }), /<span class="instruction-image-holder"><img/);
  // Out-of-range or malformed widths fall back to the natural width, and the
  // screenshot still renders.
  for (const width of ['0%', '4%', '101%', '150%']) {
    const html = renderInstructions(`![Shot](img:${imageId}@${width})`, { productId, imageIds: [imageId] });
    assert.match(html, /<img class="instruction-image" src="\/api\/products\/product-1\/instructions\/abc123" alt="Shot"/, width);
    assert.doesNotMatch(html, /style="width:/, width);
  }
  // A malformed size is not a token at all: it stays visible as literal text.
  assert.equal(renderInstructions(`![Shot](img:${imageId}@abc)`, { productId, imageIds: [imageId] }),
    '<p>![Shot](img:abc123@abc)</p>');
  // A width never leaks into the URL or the id.
  assert.match(renderInstructions(`![Shot](img:${imageId}@45%)`, { productId, imageIds: [imageId] }), /instructions\/abc123"/);
});

test('removed screenshots are reported only when the caller supplies the image list', () => {
  const token = '![Gone](img:deleted-image)';
  assert.equal(renderInstructions(token, { productId: 'p', imageIds: [] }),
    '<figure class="instruction-figure"><span class="instruction-image-missing">Screenshot removed</span><figcaption>Gone</figcaption></figure>');
  // Without a list (demo catalogue) the token still renders as an image element.
  assert.match(renderInstructions(token, { productId: 'p' }), /<img class="instruction-image"/);
  // External images are not allowed: they stay literal text, escaped.
  assert.equal(renderInstructions('![external](https://example.com/shot.png)'),
    '<p>![external](https://example.com/shot.png)</p>');
});

test('screenshot helpers validate ids and collect references', () => {
  assert.equal(parseInstructionImageToken('img:abc_1-2'), 'abc_1-2');
  assert.equal(parseInstructionImageToken('img:'), '');
  assert.equal(parseInstructionImageToken('https://example.com/x.png'), '');
  assert.equal(parseInstructionImageToken('img:' + 'a'.repeat(65)), '');
  assert.equal(isValidInstructionImageId('abc_1-2'), true);
  assert.equal(isValidInstructionImageId('abc"onerror'), false);
  assert.equal(isValidInstructionImageId(''), false);
  assert.equal(instructionImageToken('abc'), 'img:abc');
  assert.equal(instructionImageToken('abc', 45), 'img:abc@45%');
  assert.equal(instructionImageToken('abc', 0), 'img:abc');
  assert.equal(instructionImageToken('abc', 150), 'img:abc');
  assert.equal(instructionImageToken('abc', 44.6), 'img:abc@45%');
  assert.deepEqual(parseInstructionImageTarget('img:abc@45%'), { id: 'abc', width: 45 });
  assert.deepEqual(parseInstructionImageTarget('img:abc'), { id: 'abc', width: null });
  assert.deepEqual(parseInstructionImageTarget('img:abc@101%'), { id: 'abc', width: null });
  assert.deepEqual(parseInstructionImageTarget('not-an-image'), { id: '', width: null });
  assert.equal(instructionImageUrl('product 1', 'img id'), '/api/products/product%201/instructions/img%20id');
  assert.deepEqual(
    extractInstructionImageIds('![a](img:one) text ![b](img:two@40%) ![c](img:one) ![d](https://example.com/x.png)'),
    ['one', 'two']
  );
});

test('instructions share the metadata length limit with the server validator', () => {
  assert.equal(MAX_INSTRUCTION_LENGTH, 12000);
  const base = { description: '', developerName: 'Developer' };
  assert.equal(normalizeProductMetadata({ ...base, instructions: 'x'.repeat(12000) }).instructions.length, 12000);
  assert.throws(() => normalizeProductMetadata({ ...base, instructions: 'x'.repeat(12001) }), MetadataValidationError);
});
