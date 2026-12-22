<script>
  import { tick } from 'svelte';
  import {
    checkWishInput,
    findDuplicateWish,
    MAX_WISH_DESCRIPTION_LENGTH,
    MAX_WISH_DEVELOPER_LENGTH,
    MAX_WISH_NAME_LENGTH,
    MAX_WISH_NOTE_LENGTH,
    MAX_WISH_URL_LENGTH,
    WISH_STATUS_OPTIONS,
    wishStatusLabel
  } from './wishlist.js';

  export let wishes = [];
  export let products = [];
  export let isAdmin = false;
  export let message = '';
  export let focusWishId = '';
  export let onSave = async () => {};
  export let onRemove = async () => {};
  export let onInterest = async () => {};
  export let onStatus = async () => {};
  export let onOpenProduct = () => {};

  const emptyDraft = () => ({ name: '', url: '', developer: '', description: '' });

  let tab = 'wanted';
  let editor = null; // { id, draft } while adding or editing
  let decision = null; // { wish, status, note, productId, search } while an admin changes status
  let busy = false;
  let error = '';
  let actionError = '';
  let focused = '';

  $: shown = wishes.filter((wish) => wish.status === tab);
  $: developers = [...new Set([...products.map((product) => product.maker), ...wishes.map((wish) => wish.developer)]
    .filter((name) => name && name !== 'Unknown developer'))].sort((a, b) => a.localeCompare(b));
  $: duplicate = editor && !editor.id ? findDuplicateWish(wishes, editor.draft) : null;
  $: productMatches = decision?.search.trim()
    ? products.filter((product) => product.name.toLowerCase().includes(decision.search.trim().toLowerCase())).slice(0, 8)
    : [];
  $: linkedProduct = decision?.productId ? products.find((product) => product.id === decision.productId) : null;
  // Jump to the wish a notification points at, once it has loaded.
  $: if (focusWishId && focusWishId !== focused) showWish(focusWishId);

  async function showWish(id) {
    const wish = wishes.find((item) => item.id === id);
    if (!wish) return;
    focused = id;
    tab = wish.status;
    await tick();
    document.getElementById(`wish-${id}`)?.scrollIntoView({ block: 'center' });
  }

  function openEditor(wish = null) {
    error = '';
    editor = wish
      ? { id: wish.id, draft: { name: wish.name, url: wish.url, developer: wish.developer, description: wish.description } }
      : { id: '', draft: emptyDraft() };
  }

  function openDecision(wish, status) {
    error = '';
    decision = { wish, status, note: wish.status === status ? wish.note : '', productId: wish.productId || '', search: '' };
  }

  function closeModals() {
    if (busy) return;
    editor = null;
    decision = null;
  }

  async function run(action, setError) {
    busy = true;
    setError('');
    try {
      await action();
      return true;
    } catch (failure) {
      setError(failure?.message || 'Could not save the wish list.');
      return false;
    } finally {
      busy = false;
    }
  }

  async function submitWish(event) {
    event.preventDefault();
    const { problem } = checkWishInput(editor.draft);
    if (problem) {
      error = problem;
      return;
    }
    const adding = !editor.id;
    if (await run(() => onSave(editor.id, { ...editor.draft, allowDuplicate: Boolean(duplicate) }), (value) => (error = value))) {
      editor = null;
      if (adding) tab = 'wanted';
    }
  }

  async function submitDecision(event) {
    event.preventDefault();
    const { wish, status, note, productId } = decision;
    if (await run(() => onStatus(wish, { status, note, productId }), (value) => (error = value))) {
      decision = null;
      tab = status;
    }
  }

  async function joinDuplicate() {
    const wish = duplicate;
    if (await run(() => onInterest(wish, true), (value) => (error = value))) {
      editor = null;
      tab = 'wanted';
    }
  }

  const act = (action) => run(action, (value) => (actionError = value));

  function remove(wish) {
    if (window.confirm(`Remove "${wish.name}" from the wish list?`)) void act(() => onRemove(wish));
  }
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && closeModals()} />

<section class="page-heading">
  <div>
    <div class="eyebrow">SHARED REQUESTS</div>
    <h1>Wish list</h1>
    <p class="subheading">Products we would like but do not have yet. Everyone shares this list.</p>
  </div>
  <div class="heading-right">
    <button type="button" class="wish-primary" onclick={() => openEditor()}>+ Add a product</button>
  </div>
</section>

<div class="wish-tabs" role="group" aria-label="Wish status">
  {#each WISH_STATUS_OPTIONS as option (option.value)}
    <button type="button" class:active={tab === option.value} aria-pressed={tab === option.value} onclick={() => (tab = option.value)}>
      {option.label} <span>{wishes.filter((wish) => wish.status === option.value).length}</span>
    </button>
  {/each}
</div>

{#if message || actionError}<p class="ticket-form-error" role="alert">{actionError || message}</p>{/if}

{#if shown.length}
  <div class="wish-list">
    {#each shown as wish (wish.id)}
      <article class="wish-card" class:focused={wish.id === focusWishId} id={`wish-${wish.id}`}>
        <div class="wish-head">
          <div>
            <h2>{wish.name}</h2>
            <small>{wish.developer}</small>
          </div>
          <a href={wish.url} target="_blank" rel="noopener noreferrer">Product page ↗</a>
        </div>
        {#if wish.description}<p class="wish-description">{wish.description}</p>{/if}
        <p class="wish-people">
          Requested by <strong>{wish.requestedBy}</strong> on {new Date(wish.createdAt).toLocaleDateString('en-GB')}
          {#if wish.alsoWantedBy.length}<br />Also wanted by <strong>{wish.alsoWantedBy.join(', ')}</strong>{/if}
        </p>
        {#if wish.note}<p class="wish-note">{wishStatusLabel(wish.status)}: {wish.note}</p>{/if}
        <div class="wish-actions">
          {#if wish.status === 'wanted' && !wish.isMine}
            <button type="button" class:on={wish.isInterested} aria-pressed={wish.isInterested} disabled={busy} onclick={() => act(() => onInterest(wish, !wish.isInterested))}>
              {wish.isInterested ? '✓ I want this too' : 'I want this too'}
            </button>
          {/if}
          {#if wish.productId}<button type="button" onclick={() => onOpenProduct(wish.productId)}>View in library</button>{/if}
          <span class="wish-spacer"></span>
          {#if isAdmin}
            {#if wish.status === 'wanted'}
              <button type="button" onclick={() => openDecision(wish, 'available')}>Mark available</button>
              <button type="button" onclick={() => openDecision(wish, 'declined')}>Decline</button>
            {:else}
              <button type="button" disabled={busy} onclick={() => act(() => onStatus(wish, { status: 'wanted' }))}>Move back to Wanted</button>
            {/if}
          {/if}
          {#if isAdmin || (wish.isMine && wish.status === 'wanted')}
            <button type="button" onclick={() => openEditor(wish)}>Edit</button>
            {#if isAdmin || !wish.alsoWantedBy.length}
              <button type="button" disabled={busy} onclick={() => remove(wish)}>Remove</button>
            {/if}
          {/if}
        </div>
      </article>
    {/each}
  </div>
{:else}
  <div class="wish-empty">
    <strong>Nothing {tab === 'wanted' ? 'on the wish list yet' : `marked ${tab}`}</strong>
  </div>
{/if}

{#if editor}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && closeModals()}>
    <form class="edit-modal wish-modal" onsubmit={submitWish} aria-labelledby="wish-modal-title" novalidate>
      <div class="modal-heading">
        <div>
          <div class="eyebrow">WISH LIST</div>
          <h2 id="wish-modal-title">{editor.id ? 'Edit wish' : 'Add a product'}</h2>
        </div>
        <button type="button" class="close-modal" aria-label="Close" onclick={closeModals}>×</button>
      </div>
      <div class="wish-fields">
        <label>Product name<input bind:value={editor.draft.name} maxlength={MAX_WISH_NAME_LENGTH} required /></label>
        <label>Product URL<input type="url" inputmode="url" bind:value={editor.draft.url} maxlength={MAX_WISH_URL_LENGTH} placeholder="https://" required /></label>
        <label>Developer<input bind:value={editor.draft.developer} maxlength={MAX_WISH_DEVELOPER_LENGTH} list="wish-developers" required /></label>
        <datalist id="wish-developers">{#each developers as name (name)}<option value={name}></option>{/each}</datalist>
        <label>Description (optional)<textarea bind:value={editor.draft.description} maxlength={MAX_WISH_DESCRIPTION_LENGTH} rows="4"></textarea></label>
      </div>
      {#if duplicate}
        <div class="wish-duplicate" role="status">
          <p><strong>{duplicate.name}</strong> is already on the list ({wishStatusLabel(duplicate.status)}), requested by {duplicate.requestedBy}.</p>
          {#if duplicate.status === 'wanted' && !duplicate.isMine && !duplicate.isInterested}
            <button type="button" disabled={busy} onclick={joinDuplicate}>I want this too</button>
          {/if}
        </div>
      {/if}
      {#if error}<p class="ticket-form-error" role="alert">{error}</p>{/if}
      <div class="wish-modal-actions">
        <button type="button" onclick={closeModals}>Cancel</button>
        <button type="submit" class="wish-primary" disabled={busy}>{editor.id ? 'Save changes' : duplicate ? 'Add anyway' : 'Add to wish list'}</button>
      </div>
    </form>
  </div>
{/if}

{#if decision}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && closeModals()}>
    <form class="edit-modal wish-modal" onsubmit={submitDecision} aria-labelledby="wish-decision-title">
      <div class="modal-heading">
        <div>
          <div class="eyebrow">{decision.status === 'available' ? 'MARK AVAILABLE' : 'DECLINE'}</div>
          <h2 id="wish-decision-title">{decision.wish.name}</h2>
        </div>
        <button type="button" class="close-modal" aria-label="Close" onclick={closeModals}>×</button>
      </div>
      <div class="wish-fields">
        {#if decision.status === 'available'}
          {#if linkedProduct}
            <p class="wish-linked">Linked to <strong>{linkedProduct.name}</strong>
              <button type="button" onclick={() => (decision.productId = '')}>Remove link</button></p>
          {:else}
            <label>Link to a library product (optional)<input type="search" bind:value={decision.search} placeholder="Type part of the product name" /></label>
            {#if productMatches.length}
              <div class="wish-matches">
                {#each productMatches as product (product.id)}
                  <button type="button" onclick={() => { decision.productId = product.id; decision.search = ''; }}>{product.name} <small>{product.maker}</small></button>
                {/each}
              </div>
            {/if}
          {/if}
        {/if}
        <label>{decision.status === 'available' ? 'Note to requesters (optional)' : 'Reason'}<textarea bind:value={decision.note} maxlength={MAX_WISH_NOTE_LENGTH} rows="3" required={decision.status === 'declined'}></textarea></label>
      </div>
      <p class="wish-hint">Everyone who asked for this is notified by the bell icon.</p>
      {#if error}<p class="ticket-form-error" role="alert">{error}</p>{/if}
      <div class="wish-modal-actions">
        <button type="button" onclick={closeModals}>Cancel</button>
        <button type="submit" class="wish-primary" disabled={busy}>{decision.status === 'available' ? 'Mark available' : 'Decline wish'}</button>
      </div>
    </form>
  </div>
{/if}
