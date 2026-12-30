<script>
  import { tick } from 'svelte';
  import {
    extractInstructionImageIds,
    instructionImageToken,
    MAX_INSTRUCTION_LENGTH,
    parseInstructionImageTarget,
    renderInstructions
  } from './instructions.js';

  // How close to a screenshot's bottom-right corner a pointer must be to grab
  // the resize grip.
  const GRIP_SIZE = 26;

  export let value = '';
  export let productId = '';
  export let images = [];
  export let demo = false;
  export let onAddImage = async () => ({ ok: false, error: 'Screenshots cannot be uploaded here.' });
  export let onRemoveImage = async () => ({ ok: false, error: 'Screenshots cannot be removed here.' });

  let tab = 'write';
  let message = '';
  let busy = false;
  let textarea = null;
  let fileInput = null;

  $: text = value || '';
  $: imageIds = images.map((image) => image.id);
  $: previewHtml = renderInstructions(text, { productId, imageIds });
  // References to screenshots that have since been removed, so the author is
  // warned before saving rather than finding "Screenshot removed" on the page.
  $: missingReferences = extractInstructionImageIds(text).filter((id) => !imageIds.includes(id));

  async function applyEdit(before, after = '', placeholder = '') {
    const start = textarea?.selectionStart ?? text.length;
    const end = textarea?.selectionEnd ?? start;
    const selected = text.slice(start, end) || placeholder;
    value = `${text.slice(0, start)}${before}${selected}${after}${text.slice(end)}`;
    await tick();
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
  }

  async function prefixLine(prefix) {
    const cursor = textarea?.selectionStart ?? text.length;
    const lineStart = text.lastIndexOf('\n', cursor - 1) + 1;
    value = `${text.slice(0, lineStart)}${prefix}${text.slice(lineStart)}`;
    await tick();
    if (!textarea) return;
    textarea.focus();
    const next = cursor + prefix.length;
    textarea.setSelectionRange(next, next);
  }

  async function insertAtCursor(snippet) {
    const start = textarea?.selectionStart ?? text.length;
    const end = textarea?.selectionEnd ?? start;
    value = `${text.slice(0, start)}${snippet}${text.slice(end)}`;
    await tick();
    if (!textarea) return;
    textarea.focus();
    const next = start + snippet.length;
    textarea.setSelectionRange(next, next);
  }

  async function uploadAndInsert(file) {
    if (!file) return;
    busy = true;
    message = '';
    try {
      const result = await onAddImage(file);
      if (!result?.ok || !result.image) {
        message = result?.error || 'Could not upload the screenshot.';
        return;
      }
      const alt = (file.name || 'Screenshot')
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim() || 'Screenshot';
      await insertAtCursor(`\n\n![${alt}](${instructionImageToken(result.image.id)})\n`);
      message = 'Screenshot inserted.';
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
    }
  }

  async function chooseImage(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    await uploadAndInsert(file);
  }

  async function handlePaste(event) {
    const item = [...(event.clipboardData?.items || [])]
      .find((entry) => entry.kind === 'file' && entry.type.startsWith('image/'));
    if (!item) return;
    event.preventDefault();
    await uploadAndInsert(item.getAsFile());
  }

  async function handleDrop(event) {
    event.preventDefault();
    const file = [...(event.dataTransfer?.files || [])]
      .find((entry) => entry.type.startsWith('image/'));
    await uploadAndInsert(file);
  }

  // Screenshots are sized by dragging their bottom-right corner in Preview. The
  // width is a percentage of the instruction column, so the screenshot keeps its
  // aspect ratio and stays proportional on a phone; the file itself is untouched
  // and the detail view still opens it at full size.
  let resizing = false;
  let drag = null;

  // Attached to the Preview container, which survives the innerHTML swaps, so the
  // listeners live outside the rendered HTML and no inline handlers are emitted.
  function resizeHandlers(node) {
    node.addEventListener('pointerdown', startResize);
    node.addEventListener('dblclick', resetWidth);
    return {
      destroy() {
        node.removeEventListener('pointerdown', startResize);
        node.removeEventListener('dblclick', resetWidth);
      }
    };
  }

  function screenshotUnder(event) {
    const image = event.target?.closest?.('img.instruction-image');
    if (!image || (event.currentTarget && !event.currentTarget.contains(image))) return null;
    return image;
  }

  function startResize(event) {
    if (event.button !== 0) return;
    const image = screenshotUnder(event);
    if (!image) return;
    const rect = image.getBoundingClientRect();
    const inGrip = event.clientX >= rect.right - GRIP_SIZE && event.clientY >= rect.bottom - GRIP_SIZE;
    if (!inGrip) return;
    event.preventDefault();
    const panel = event.currentTarget.getBoundingClientRect();
    drag = {
      key: Number(image.getAttribute('data-image-key') ?? 0),
      holder: image.closest('.instruction-image-holder') || image,
      startX: event.clientX,
      startWidth: rect.width,
      columnWidth: panel.width || 1,
      percent: null
    };
    resizing = true;
    window.addEventListener('pointermove', moveResize);
    window.addEventListener('pointerup', endResize, { once: true });
    window.addEventListener('pointercancel', endResize, { once: true });
  }

  function moveResize(event) {
    if (!drag) return;
    const width = drag.startWidth + (event.clientX - drag.startX);
    const percent = Math.round((width / drag.columnWidth) * 100);
    drag.percent = Math.min(99, Math.max(5, percent));
    drag.holder.style.width = `${drag.percent}%`;
    drag.holder.setAttribute('data-width', String(drag.percent));
  }

  async function endResize() {
    window.removeEventListener('pointermove', moveResize);
    resizing = false;
    if (!drag) return;
    const { key, percent } = drag;
    drag = null;
    if (percent === null) return;
    await setImageWidth(key, percent);
  }

  // Rewrites the size of the nth screenshot token, so two copies of the same
  // screenshot can be shown at different sizes.
  async function setImageWidth(key, percent) {
    let index = 0;
    const next = text.replace(/!\[([^\]\n]*)\]\((img:[A-Za-z0-9_-]+(?:@\d{1,3}%)?)\)/g, (match, alt, target) => {
      if (index++ !== key) return match;
      const { id } = parseInstructionImageTarget(target);
      if (!id) return match;
      return `![${alt}](${instructionImageToken(id, percent)})`;
    });
    if (next === text) return;
    value = next;
    message = percent === null || percent >= 99
      ? 'Screenshot shown at full width.'
      : `Screenshot set to ${percent}% wide.`;
  }

  async function resetWidth(event) {
    const image = screenshotUnder(event);
    if (!image) return;
    await setImageWidth(Number(image.getAttribute('data-image-key') ?? 0), null);
  }

  async function removeImage(image) {
    if (!confirm('Remove this screenshot? Any reference to it is removed from the text too.')) return;
    busy = true;
    message = '';
    try {
      const result = await onRemoveImage(image);
      if (!result?.ok) {
        message = result?.error || 'Could not remove the screenshot.';
        return;
      }
      const safeId = image.id.replace(/[^A-Za-z0-9_-]/g, '');
      value = text.replace(new RegExp(`\\n*!\\[[^\\]\\n]*\\]\\(img:${safeId}\\)\\n*`, 'g'), '\n\n').trim();
      message = 'Screenshot removed.';
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="instruction-editor">
  <div class="instruction-tabs">
    <button type="button" class:chosen={tab === 'write'} onclick={() => (tab = 'write')}>Write</button>
    <button type="button" class:chosen={tab === 'preview'} onclick={() => (tab = 'preview')}>Preview</button>
    <span class="instruction-count" class:over={text.length > MAX_INSTRUCTION_LENGTH}>
      {text.length} / {MAX_INSTRUCTION_LENGTH}
    </span>
  </div>

  {#if tab === 'write'}
    <div class="instruction-toolbar" role="group" aria-label="Formatting">
      <button type="button" title="Bold" onclick={() => applyEdit('**', '**', 'bold text')}>B</button>
      <button type="button" title="Italic" onclick={() => applyEdit('*', '*', 'italic text')}><em>I</em></button>
      <button type="button" title="Inline code" onclick={() => applyEdit('`', '`', 'code')}>&lt;/&gt;</button>
      <button type="button" title="Heading" onclick={() => prefixLine('## ')}>H</button>
      <button type="button" title="Bullet list" onclick={() => prefixLine('- ')}>• List</button>
      <button type="button" title="Numbered list" onclick={() => prefixLine('1. ')}>1. List</button>
      <button type="button" title="Code block" onclick={() => applyEdit('\n```\n', '\n```\n', 'code block')}>&#123; &#125;</button>
      <button type="button" title="Link" onclick={() => applyEdit('[', '](https://)', 'link text')}>Link</button>
      <button type="button" class="instruction-insert" disabled={busy} onclick={() => fileInput?.click()}>
        {busy ? 'Uploading…' : '+ Screenshot'}
      </button>
      <input
        class="instruction-file-input"
        bind:this={fileInput}
        type="file"
        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
        onchange={chooseImage}
      />
    </div>
    <textarea
      bind:this={textarea}
      bind:value
      rows="10"
      aria-label="Installation instructions"
      placeholder="Write the steps. Paste a screenshot (Ctrl+V) or drag one in to show it inside the guide."
      onpaste={handlePaste}
      ondragover={(event) => event.preventDefault()}
      ondrop={handleDrop}
    ></textarea>
  {:else}
    <div class="instruction-preview-panel" class:resizing>
      {#if text.trim()}
        <div class="instructions-preview installation-body" use:resizeHandlers>{@html previewHtml}</div>
      {:else}
        <p class="instruction-empty">Nothing to preview yet.</p>
      {/if}
    </div>
  {/if}

  {#if message}<span class="field-hint">{message}</span>{/if}
  {#if text.length > MAX_INSTRUCTION_LENGTH}
    <span class="field-error">Too long to save: shorten by {text.length - MAX_INSTRUCTION_LENGTH} characters.</span>
  {/if}
  {#if missingReferences.length > 0}
    <span class="field-error">
      {missingReferences.length} screenshot reference{missingReferences.length === 1 ? '' : 's'} no longer
      match an uploaded image. Remove the reference or upload the screenshot again.
    </span>
  {/if}

  <div class="instruction-images">
    <span class="field-hint">
      {images.length === 0 ? 'No screenshots yet' : `${images.length} screenshot${images.length === 1 ? '' : 's'}`}
      · JPG or PNG, 10 MB each{demo ? ' · uploads need the deployed app' : ''}
    </span>
    {#if images.length}
      <div class="instruction-thumb-row">
        {#each images as image (image.id)}
          <div class="instruction-thumb">
            <button
              type="button"
              class="instruction-thumb-insert"
              title="Insert this screenshot into the text"
              onclick={() => insertAtCursor(`![Screenshot](${instructionImageToken(image.id)})`)}
            >
              <img src={image.url} alt="" loading="lazy" />
            </button>
            <button
              type="button"
              class="instruction-thumb-remove"
              aria-label="Remove screenshot"
              title="Remove screenshot"
              onclick={() => removeImage(image)}
            >×</button>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <details class="instruction-help">
    <summary>Formatting help</summary>
    <div>
      <code>## Heading</code> <code>**bold**</code> <code>*italic*</code> <code>`code`</code>
      <code>- list</code> <code>1. list</code> <code>[text](https://…)</code>. Start and end a code block
      with three backticks. Single line breaks are kept as typed. Raw HTML and tables are not supported,
      and screenshots are the only images that can be shown.<br />
      In <strong>Preview</strong>, drag a screenshot's bottom-right corner to resize it (the ratio is kept,
      stored as <code>@45%</code> in the text) and double-click one to go back to full width.
    </div>
  </details>
</div>
