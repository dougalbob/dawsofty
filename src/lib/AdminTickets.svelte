<script>
  import { osLabel, r2rLabel, statusLabel, TICKET_STATUS_OPTIONS } from './tickets.js';

  export let tickets = [];
  export let counts = { totalOpenCount: 0, openCount: 0, inProgressCount: 0, userOpenCount: 0, mineOpenCount: 0 };
  export let scope = 'all';
  export let statusFilter = 'active';
  export let currentEmail = '';
  export let focusTicketId = '';
  export let message = '';
  export let loading = false;
  export let demoMode = false;
  export let onChangeFilter = () => {};
  export let onSaveUpdate = async () => {};
  export let onOpenProduct = () => {};
  export let onOpenLightbox = () => {};

  let drafts = {};
  let savingId = '';
  let rowMessages = {};
  let rowErrors = {};

  $: {
    const nextDrafts = { ...drafts };
    for (const ticket of tickets) {
      if (!nextDrafts[ticket.id]) {
        nextDrafts[ticket.id] = {
          status: ticket.status,
          adminResponse: ticket.adminResponse || ''
        };
      }
    }
    drafts = nextDrafts;
  }

  function draftFor(ticket) {
    return drafts[ticket.id] || { status: ticket.status, adminResponse: ticket.adminResponse || '' };
  }

  function setDraftField(ticket, field, value) {
    drafts = {
      ...drafts,
      [ticket.id]: { ...draftFor(ticket), [field]: value }
    };
    if (rowMessages[ticket.id]) rowMessages = { ...rowMessages, [ticket.id]: '' };
    if (rowErrors[ticket.id]) rowErrors = { ...rowErrors, [ticket.id]: '' };
  }

  function isOwnTicket(ticket) {
    if (demoMode && !currentEmail) return ticket.reporterRole === 'admin';
    return Boolean(currentEmail && ticket.reporterEmail === currentEmail.toLowerCase());
  }

  async function submitUpdate(ticket) {
    const draft = draftFor(ticket);
    savingId = ticket.id;
    rowMessages = { ...rowMessages, [ticket.id]: '' };
    rowErrors = { ...rowErrors, [ticket.id]: '' };
    try {
      const updated = await onSaveUpdate(ticket, {
        status: draft.status,
        adminResponse: draft.adminResponse
      });
      if (updated) {
        drafts = {
          ...drafts,
          [ticket.id]: { status: updated.status, adminResponse: updated.adminResponse || '' }
        };
      }
      rowMessages = {
        ...rowMessages,
        [ticket.id]: isOwnTicket(ticket) ? 'Saved.' : 'Saved. User notified via the bell icon.'
      };
    } catch (error) {
      rowErrors = { ...rowErrors, [ticket.id]: error?.message || 'Could not save update.' };
    } finally {
      savingId = '';
    }
  }
</script>

<section class="page-heading">
  <div>
    <div class="eyebrow">ADMIN SUPPORT</div>
    <h1>Tickets</h1>
    <p class="subheading">Review installation and stability reports raised by users, plus reminders you raised for yourself.</p>
  </div>
  <div class="heading-right">
    <div class="collection-stat">
      <span class="stat-number">{counts.totalOpenCount}</span>
      <span>open<br />{counts.totalOpenCount === 1 ? 'ticket' : 'tickets'}</span>
    </div>
  </div>
</section>

<div class="ticket-toolbar">
  <div class="admin-tabs ticket-scope-tabs" role="tablist" aria-label="Filter tickets by source">
    <button type="button" class:active={scope === 'all'} onclick={() => onChangeFilter('all', statusFilter)}>
      All ({counts.totalOpenCount})
    </button>
    <button type="button" class:active={scope === 'users'} onclick={() => onChangeFilter('users', statusFilter)}>
      User tickets ({counts.userOpenCount})
    </button>
    <button type="button" class:active={scope === 'mine'} onclick={() => onChangeFilter('mine', statusFilter)}>
      My reminders ({counts.mineOpenCount})
    </button>
  </div>

  <label class="ticket-status-filter">
    <span>Status</span>
    <select value={statusFilter} onchange={(event) => onChangeFilter(scope, event.currentTarget.value)}>
      <option value="active">Open &amp; in progress</option>
      <option value="open">Open</option>
      <option value="in_progress">In progress</option>
      <option value="resolved">Resolved</option>
      <option value="closed">Closed</option>
      <option value="all">All statuses</option>
    </select>
  </label>
</div>

{#if message}
  <p class="review-message" role="alert">{message}</p>
{/if}

{#if loading && !tickets.length}
  <div class="empty-state"><h3>Loading tickets…</h3></div>
{:else if tickets.length}
  <div class="ticket-admin-list">
    {#each tickets as ticket (ticket.id)}
      {@const draft = draftFor(ticket)}
      {@const own = isOwnTicket(ticket)}
      <article class="ticket-admin-card" class:focused={focusTicketId === ticket.id} id={`ticket-card-${ticket.id}`}>
        <div class="ticket-admin-top">
          <div class="ticket-admin-title">
            <span class="ticket-number">#{ticket.ticketNumber}</span>
            <span class={`ticket-status-badge status-${ticket.status}`}>{statusLabel(ticket.status)}</span>
            <span class="ticket-chip" class:ticket-chip-self={own}>{own ? 'My reminder' : ticket.reporterEmail}</span>
          </div>
          <small class="ticket-date">Updated {new Date(ticket.updatedAt).toLocaleString('en-GB')}</small>
        </div>

        <div class="ticket-admin-product">
          {#if ticket.productId && ticket.productActive}
            <button type="button" class="text-vendor-link" onclick={() => onOpenProduct(ticket.productId)}>
              <strong>{ticket.productName}</strong> <span>↗</span>
            </button>
          {:else}
            <strong>{ticket.productName}</strong>
          {/if}
          {#if ticket.releaseGroup}
            <span class="ticket-chip">{ticket.releaseGroup}</span>
          {/if}
          <span class="ticket-chip">OS: {osLabel(ticket.operatingSystem)}</span>
          {#if ticket.isR2R}
            <span class="ticket-chip" class:ticket-chip-warn={ticket.r2rToolsInstalled !== 'yes'}>
              R2R tools installed: {r2rLabel(ticket.r2rToolsInstalled)}
            </span>
          {/if}
        </div>

        <p class="ticket-admin-description">{ticket.description}</p>

        {#if ticket.attachments?.length}
          <div class="ticket-thumb-row">
            {#each ticket.attachments as attachment (attachment.id)}
              <div class="ticket-thumb-card compact">
                <button
                  type="button"
                  class="ticket-thumb-btn"
                  title={`Open ${attachment.name}`}
                  onclick={() => onOpenLightbox({ url: attachment.url, name: attachment.name })}
                >
                  <img src={attachment.url} alt={attachment.name} />
                </button>
              </div>
            {/each}
          </div>
        {/if}

        <div class="ticket-admin-respond">
          <label class="ticket-inline-field">
            <span>Status</span>
            <select value={draft.status} onchange={(event) => setDraftField(ticket, 'status', event.currentTarget.value)}>
              {#each TICKET_STATUS_OPTIONS as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
          <label class="ticket-inline-field ticket-inline-grow">
            <span>{own ? 'Reminder notes' : 'Admin response (notifies user via bell icon)'}</span>
            <textarea
              rows="2"
              value={draft.adminResponse}
              placeholder={own ? 'Add notes on what you want to check…' : 'Write a concise response or resolution note…'}
              oninput={(event) => setDraftField(ticket, 'adminResponse', event.currentTarget.value)}
            ></textarea>
          </label>
          <div class="ticket-inline-actions">
            <button
              type="button"
              class="save-btn"
              disabled={savingId === ticket.id}
              onclick={() => submitUpdate(ticket)}
            >
              {savingId === ticket.id ? 'Saving…' : 'Save update'}
            </button>
          </div>
        </div>

        {#if rowMessages[ticket.id]}
          <small class="ticket-row-saved" role="status">{rowMessages[ticket.id]}</small>
        {/if}
        {#if rowErrors[ticket.id]}
          <small class="ticket-row-error" role="alert">{rowErrors[ticket.id]}</small>
        {/if}
      </article>
    {/each}
  </div>
{:else}
  <div class="empty-state">
    <div>✓</div>
    <h3>No tickets matching this filter</h3>
    <p>Open tickets raised by users or reminder tickets you raise from product pages will appear here.</p>
  </div>
{/if}
