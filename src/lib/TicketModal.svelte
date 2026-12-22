<script>
  import {
    isOpenTicketStatus,
    isR2RReleaseGroup,
    MAX_TICKET_ATTACHMENTS,
    MAX_TICKET_DESCRIPTION_LENGTH,
    MAX_TICKET_IMAGE_BYTES,
    statusLabel,
    TICKET_OS_OPTIONS,
    TICKET_R2R_OPTIONS
  } from './tickets.js';

  export let open = false;
  export let product = null;
  export let ticket = null;
  export let demoMode = false;
  export let onClose = () => {};
  export let onSubmit = async () => {};
  export let onRemoveAttachment = async () => {};
  export let onOpenLightbox = () => {};

  let operatingSystem = '';
  let r2rToolsInstalled = '';
  let description = '';
  let pendingFiles = [];
  let errorMessage = '';
  let busy = false;
  let initializedKey = '';

  $: showR2r = Boolean(ticket?.isR2R || isR2RReleaseGroup(ticket?.releaseGroup || product?.releaseGroup || ''));
  $: isEditing = Boolean(ticket);
  $: canEdit = !ticket || isOpenTicketStatus(ticket.status);
  $: existingAttachments = ticket?.attachments || [];
  $: totalAttachments = existingAttachments.length + pendingFiles.length;
  $: remainingSlots = Math.max(0, MAX_TICKET_ATTACHMENTS - totalAttachments);
  $: modalTitle = ticket ? `Ticket #${ticket.ticketNumber}` : 'Raise Ticket';
  $: productLabel = ticket?.productName || product?.name || '';
  $: releaseGroupLabel = ticket?.releaseGroup || product?.releaseGroup || '';

  $: {
    const key = open ? `${ticket?.id || 'new'}:${product?.id || ''}` : '';
    if (key && key !== initializedKey) {
      initializedKey = key;
      operatingSystem = ticket?.operatingSystem || '';
      r2rToolsInstalled = ticket?.r2rToolsInstalled || '';
      description = ticket?.description || '';
      clearPendingFiles();
      errorMessage = '';
    } else if (!open && initializedKey) {
      initializedKey = '';
      clearPendingFiles();
      errorMessage = '';
    }
  }

  function clearPendingFiles() {
    for (const item of pendingFiles) {
      if (item.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
    }
    pendingFiles = [];
  }

  function handleKeydown(event) {
    if (open && event.key === 'Escape' && !busy) {
      event.preventDefault();
      onClose();
    }
  }

  function chooseScreenshots(event) {
    const input = event.currentTarget;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    errorMessage = '';

    const available = MAX_TICKET_ATTACHMENTS - existingAttachments.length - pendingFiles.length;
    if (files.length > available) {
      errorMessage = `You can attach up to ${MAX_TICKET_ATTACHMENTS} JPG screenshots per ticket (${available} slot${available === 1 ? '' : 's'} remaining).`;
      return;
    }

    const next = [...pendingFiles];
    for (const file of files) {
      const isJpeg = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name || '');
      if (!isJpeg) {
        errorMessage = 'Only JPG (.jpg / .jpeg) screenshots can be attached.';
        return;
      }
      if (file.size > MAX_TICKET_IMAGE_BYTES) {
        errorMessage = `${file.name} is larger than 10 MB.`;
        return;
      }
      next.push({
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        name: file.name || 'screenshot.jpg',
        sizeBytes: file.size,
        previewUrl: URL.createObjectURL(file)
      });
    }
    pendingFiles = next;
  }

  function removePending(itemKey) {
    const found = pendingFiles.find((item) => item.key === itemKey);
    if (found?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(found.previewUrl);
    pendingFiles = pendingFiles.filter((item) => item.key !== itemKey);
    errorMessage = '';
  }

  async function removeExisting(attachment) {
    if (!ticket || busy) return;
    if (!confirm(`Remove ${attachment.name}?`)) return;
    busy = true;
    errorMessage = '';
    try {
      await onRemoveAttachment(ticket, attachment);
    } catch (error) {
      errorMessage = error?.message || 'Could not remove screenshot.';
    } finally {
      busy = false;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canEdit || busy) return;
    errorMessage = '';

    if (!operatingSystem) {
      errorMessage = 'Please select your operating system (Win, Mac, or Linux).';
      return;
    }
    if (showR2r && !r2rToolsInstalled) {
      errorMessage = 'Please answer whether you have installed the relevant R2R tools for this product.';
      return;
    }
    if (!description.trim()) {
      errorMessage = 'Please describe the issue.';
      return;
    }

    busy = true;
    try {
      await onSubmit({
        operatingSystem,
        r2rToolsInstalled: showR2r ? r2rToolsInstalled : null,
        description: description.trim(),
        newFiles: pendingFiles.map((item) => item.file)
      });
      clearPendingFiles();
    } catch (error) {
      errorMessage = error?.message || 'Could not save the ticket.';
    } finally {
      busy = false;
    }
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && !busy && onClose()}>
    <form class="edit-modal ticket-modal" onsubmit={handleSubmit} aria-labelledby="ticket-modal-title">
      <div class="modal-heading">
        <div>
          <div class="eyebrow">{isEditing ? `TICKET #${ticket.ticketNumber} · ${statusLabel(ticket.status).toUpperCase()}` : 'SUPPORT TICKET'}</div>
          <h2 id="ticket-modal-title">{modalTitle}</h2>
        </div>
        <button type="button" class="close-modal" aria-label="Close ticket dialog" disabled={busy} onclick={onClose}>×</button>
      </div>

      <div class="ticket-product-strip">
        <strong>{productLabel}</strong>
        {#if releaseGroupLabel}
          <span class="ticket-chip" class:ticket-chip-warn={showR2r}>Release Group: {releaseGroupLabel}</span>
        {/if}
        {#if isEditing}
          <span class={`ticket-status-badge status-${ticket.status}`}>{statusLabel(ticket.status)}</span>
        {/if}
      </div>

      {#if isEditing && ticket.adminResponse}
        <div class="ticket-admin-callout" role="note">
          <div class="eyebrow">ADMIN RESPONSE</div>
          <p>{ticket.adminResponse}</p>
          {#if ticket.adminRespondedAt}
            <small>{new Date(ticket.adminRespondedAt).toLocaleString('en-GB')}</small>
          {/if}
        </div>
      {/if}

      {#if isEditing && !canEdit}
        <p class="ticket-readonly-note">This ticket is {statusLabel(ticket.status).toLowerCase()} and can no longer be edited. Raise a new ticket from the product page if the issue comes back.</p>
      {/if}

      <div class="ticket-form-stack">
        <fieldset class="ticket-fieldset" disabled={!canEdit || busy}>
          <legend>1. Operating System</legend>
          <div class="ticket-option-row">
            {#each TICKET_OS_OPTIONS as option (option.value)}
              <label class="ticket-choice" class:selected={operatingSystem === option.value}>
                <input
                  type="radio"
                  name="ticket-os"
                  value={option.value}
                  checked={operatingSystem === option.value}
                  onchange={() => { operatingSystem = option.value; errorMessage = ''; }}
                />
                <span>{option.label}</span>
              </label>
            {/each}
          </div>
        </fieldset>

        {#if showR2r}
          <fieldset class="ticket-fieldset ticket-fieldset-r2r" disabled={!canEdit || busy}>
            <legend>2. Have you installed relevant R2R tools for this product?</legend>
            <div class="ticket-option-row">
              {#each TICKET_R2R_OPTIONS as option (option.value)}
                <label class="ticket-choice" class:selected={r2rToolsInstalled === option.value}>
                  <input
                    type="radio"
                    name="ticket-r2r"
                    value={option.value}
                    checked={r2rToolsInstalled === option.value}
                    onchange={() => { r2rToolsInstalled = option.value; errorMessage = ''; }}
                  />
                  <span>{option.label}</span>
                </label>
              {/each}
            </div>
          </fieldset>
        {/if}

        <label class="form-field full">
          <span>{showR2r ? '3. Describe the issue' : '2. Describe the issue'}</span>
          <textarea
            bind:value={description}
            rows="4"
            maxlength={MAX_TICKET_DESCRIPTION_LENGTH}
            disabled={!canEdit || busy}
            placeholder="Describe the installation issue or stability problem, error messages, and steps to reproduce…"
            oninput={() => errorMessage = ''}
          ></textarea>
          <span class="field-hint">{description.length} / {MAX_TICKET_DESCRIPTION_LENGTH} characters</span>
        </label>

        <div class="form-field full">
          <span>Screenshots <span class="field-hint">JPG files only · up to {MAX_TICKET_ATTACHMENTS} files · 10 MB max each</span></span>
          {#if canEdit && remainingSlots > 0}
            <input
              type="file"
              accept="image/jpeg,.jpg,.jpeg"
              multiple
              disabled={busy}
              onchange={chooseScreenshots}
            />
          {/if}

          {#if existingAttachments.length || pendingFiles.length}
            <div class="ticket-thumb-row">
              {#each existingAttachments as attachment (attachment.id)}
                <div class="ticket-thumb-card">
                  <button
                    type="button"
                    class="ticket-thumb-btn"
                    title={`View ${attachment.name}`}
                    onclick={() => onOpenLightbox({ url: attachment.url, name: attachment.name })}
                  >
                    <img src={attachment.url} alt={attachment.name} />
                  </button>
                  <div class="ticket-thumb-meta">
                    <span title={attachment.name}>{attachment.name}</span>
                    <small>{formatBytes(attachment.sizeBytes)}</small>
                  </div>
                  {#if canEdit}
                    <button
                      type="button"
                      class="ticket-thumb-remove"
                      aria-label={`Remove ${attachment.name}`}
                      disabled={busy}
                      onclick={() => removeExisting(attachment)}
                    >×</button>
                  {/if}
                </div>
              {/each}

              {#each pendingFiles as item (item.key)}
                <div class="ticket-thumb-card pending">
                  <button
                    type="button"
                    class="ticket-thumb-btn"
                    title={`Preview ${item.name}`}
                    onclick={() => onOpenLightbox({ url: item.previewUrl, name: item.name })}
                  >
                    <img src={item.previewUrl} alt={item.name} />
                  </button>
                  <div class="ticket-thumb-meta">
                    <span title={item.name}>{item.name}</span>
                    <small>Pending · {formatBytes(item.sizeBytes)}</small>
                  </div>
                  <button
                    type="button"
                    class="ticket-thumb-remove"
                    aria-label={`Remove ${item.name}`}
                    disabled={busy}
                    onclick={() => removePending(item.key)}
                  >×</button>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      {#if errorMessage}
        <p class="ticket-form-error" role="alert">{errorMessage}</p>
      {/if}

      <div class="modal-footer">
        <span>
          {#if demoMode}
            Prototype mode — saved in this browser only.
          {:else if isEditing}
            Updates are saved to the ticket queue.
          {:else}
            Responses are notified in the app via the bell icon.
          {/if}
        </span>
        <button type="button" class="cancel-btn" disabled={busy} onclick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>
        {#if canEdit}
          <button type="submit" class="save-btn" disabled={busy}>
            {busy ? 'Saving…' : isEditing ? 'Save ticket' : 'Raise ticket'}
          </button>
        {/if}
      </div>
    </form>
  </div>
{/if}
