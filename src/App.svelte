<script>
  import { categories, products } from './catalog.js';
  let active = 'All library';
  let query = '';
  let view = 'grid';
  let vendorMode = false;
  let selectedVendor = '';
  let selected = null;
  let editing = false;
  let editDraft = {};
  let linkText = '';
  let saveNotice = '';
  let custom = {};
  if (typeof localStorage !== 'undefined') {
    try { custom = JSON.parse(localStorage.getItem('soundvault-product-edits') || '{}'); } catch { custom = {}; }
    for (const item of products) Object.assign(item, custom[item.id] || {});
  }
  $: shown = products.filter(p => (active === 'All library' || p.category === active) && (!selectedVendor || p.maker === selectedVendor) && `${p.name} ${p.maker} ${p.category} ${p.group}`.toLowerCase().includes(query.toLowerCase()));
  $: vendors = [...new Set(products.map(p => p.maker))].sort((a, b) => a.localeCompare(b));
  $: vendorProducts = vendors.map(name => ({ name, products: products.filter(p => p.maker === name && `${p.name} ${p.maker} ${p.category}`.toLowerCase().includes(query.toLowerCase())) })).filter(v => v.products.length);
  function category(name) { active = name; selected = null; selectedVendor = ''; vendorMode = false; }
  function openVendors() { vendorMode = true; selectedVendor = ''; active = 'All library'; selected = null; }
  function filterVendor(name) { vendorMode = false; selectedVendor = name; active = 'All library'; selected = null; }
  function beginEdit() {
    editDraft = { ...selected };
    linkText = (selected.links || []).join('\\n');
    editing = true;
    saveNotice = '';
  }
  function saveEdit(event) {
    event.preventDefault();
    editDraft.links = linkText.split('\\n').map(x => x.trim()).filter(Boolean);
    Object.assign(selected, editDraft);
    custom[selected.id] = { ...editDraft };
    localStorage.setItem('soundvault-product-edits', JSON.stringify(custom));
    editing = false;
    saveNotice = 'Changes saved in this browser';
    setTimeout(() => saveNotice = '', 2600);
  }
  function chooseImage(event) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (file.type !== 'image/jpeg') { alert('Please select a JPG image.'); event.currentTarget.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => editDraft.image = reader.result;
    reader.readAsDataURL(file);
  }
</script>

<svelte:head><title>Soundvault — Audio Library</title><meta name="description" content="Your audio production library, beautifully organized." /></svelte:head>
<div class="app-shell">
  <aside class="sidebar">
    <a class="brand" href="#top" onclick={() => selected = null}><span class="brand-mark">s</span><span>soundvault<span class="brand-dot">.</span></span></a>
    <div class="workspace"><div class="workspace-avatar">S</div><div><strong>Studio library</strong><small>Personal collection</small></div><span class="chevron">⌄</span></div>
    <div class="nav-label">LIBRARY</div>
    <nav><button class:active={!vendorMode && !selectedVendor && active === 'All library'} class="nav-item" onclick={() => category('All library')}><span class="nav-icon">▦</span><span>All library</span><span class="nav-count">{products.length}</span></button><button class:active={vendorMode || !!selectedVendor} class="nav-item" onclick={openVendors}><span class="nav-icon">♙</span><span>By developer</span><span class="nav-count">{vendors.length}</span></button>{#each categories.filter(item => item.name !== 'All library') as item}<button class:active={!vendorMode && !selectedVendor && active === item.name} class="nav-item" onclick={() => category(item.name)}><span class="nav-icon">{item.icon}</span><span>{item.name}</span><span class="nav-count">{item.count}</span></button>{/each}</nav>
    <div class="sidebar-bottom"><div class="sync-card"><span class="sync-dot"></span><div><strong>Library synced</strong><small>Updated just now</small></div><span class="sync-arrows">↻</span></div><button class="profile"><span class="profile-avatar">JD</span><span><strong>Studio admin</strong><small>Administrator</small></span><span class="more">···</span></button></div>
  </aside>
  <main id="top" class="main">
    <header class="topbar"><div class="breadcrumbs"><span>Library</span><span class="slash">/</span><strong>{selected ? selected.name : active}</strong></div><div class="top-actions"><button class="icon-btn" aria-label="Help">?</button><button class="icon-btn theme-btn" aria-label="Theme">◐</button><span class="top-divider"></span><button class="user-mini">JD</button></div></header>
    {#if selected}
      <section class="detail-page"><div class="detail-topline"><button class="back-link" onclick={() => selected = null}>← <span>Back to library</span></button><div class="detail-actions">{#if saveNotice}<span class="save-notice">{saveNotice}</span>{/if}<button class="edit-product" onclick={beginEdit}>✎ <span>Edit product</span></button></div></div><div class="detail-layout"><div class="detail-art {selected.color}" style:background-image={selected.image ? `linear-gradient(#10111320,#10111320),url(${selected.image})` : ''}><div class="art-grain"></div>{#if !selected.image}<span class="detail-glyph">{selected.art}</span>{/if}<span class="art-caption">{selected.maker}</span></div><div class="detail-copy"><div class="eyebrow">{selected.category} <span>·</span> {selected.group}</div><h1>{selected.name}</h1><p class="detail-maker"><button class="text-vendor-link" onclick={() => filterVendor(selected.maker)}>{selected.maker} <span>↗</span></button></p><div class="detail-tags"><span>{selected.kind}</span><span>Version {selected.version}</span></div><p class="detail-description">{selected.description}</p><div class="detail-facts"><div><small>DEVELOPER</small><strong>{selected.maker}</strong></div><div><small>SOFTWARE DATE</small><strong>{selected.date}</strong></div><div><small>ARCHIVE SIZE</small><strong>{selected.size}</strong></div></div><div class="detail-divider"></div><div class="section-title">About this product</div><p class="muted">Product notes and installation information can be added by an administrator.</p><div class="info-panels"><a class="info-panel" href={selected.website || undefined} target="_blank" rel="noreferrer"><span class="panel-icon">↗</span><div><strong>Developer website</strong><small>{selected.website || 'Not added yet'}</small></div></a><div class="info-panel"><span class="panel-icon">▶</span><div><strong>Related links</strong>{#if selected.links?.length}{#each selected.links as link}<a class="related-link" href={link} target="_blank" rel="noreferrer">{link}</a>{/each}{:else}<small>No links added yet</small>{/if}</div></div></div><div class="installation"><div class="section-title">Installation instructions</div><p class="muted">{selected.instructions || 'No installation instructions added yet.'}</p></div></div></div></section>
      {#if editing}<div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (editing = false)}><form class="edit-modal" onsubmit={saveEdit}><div class="modal-heading"><div><div class="eyebrow">ADMIN EDITOR</div><h2>Edit product</h2></div><button type="button" class="close-modal" onclick={() => editing = false}>×</button></div><div class="form-grid"><label class="form-field full">Product image <span class="field-hint">JPG only</span><input type="file" accept="image/jpeg,.jpg,.jpeg" onchange={chooseImage}/>{#if editDraft.image}<div class="image-preview"><img src={editDraft.image} alt="Product preview"/><button type="button" onclick={() => editDraft.image = ''}>Remove image</button></div>{/if}</label><label class="form-field">Developer<input bind:value={editDraft.maker} required/></label><label class="form-field">Software date / version<input bind:value={editDraft.date} placeholder="e.g. 2026 or 2.4.1"/></label><label class="form-field full">Description<textarea bind:value={editDraft.description} rows="3"></textarea></label><label class="form-field full">Installation instructions<textarea bind:value={editDraft.instructions} rows="4" placeholder="Add installation notes…"></textarea></label><label class="form-field full">Developer website<input type="url" bind:value={editDraft.website} placeholder="https://example.com"/></label><label class="form-field full">Related URLs <span class="field-hint">One URL per line (YouTube, product pages, and more)</span><textarea bind:value={linkText} rows="3" placeholder="https://www.youtube.com/watch?v=…"></textarea></label></div><div class="modal-footer"><span>Edits are currently saved in this browser only.</span><button type="button" class="cancel-btn" onclick={() => editing = false}>Cancel</button><button type="submit" class="save-btn">Save changes</button></div></form></div>{/if}
    {:else if vendorMode}
      <section class="page-heading"><div><div class="eyebrow">BROWSE YOUR COLLECTION</div><h1>By developer</h1><p class="subheading">Explore products grouped by the people who make them.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{vendors.length}</span><span>developers<br/>in your library</span></div></div></section>
      <div class="toolbar"><label class="search"><span class="search-icon">⌕</span><input bind:value={query} placeholder="Search developers or products..."/><kbd>⌘ K</kbd></label><div class="toolbar-right"><button class="filter-btn" onclick={() => {vendorMode=false; selectedVendor='';}}>▦ <span>All products</span></button></div></div>
      <div class="vendor-sections">{#each vendorProducts as vendor}<section class="vendor-section"><div class="vendor-heading"><div><h2><button onclick={() => filterVendor(vendor.name)}>{vendor.name} <span>↗</span></button></h2><p>{vendor.products.length} {vendor.products.length === 1 ? 'product' : 'products'}</p></div><button class="vendor-view-all" onclick={() => filterVendor(vendor.name)}>View all products →</button></div><div class="product-grid">{#each vendor.products as product (product.id)}<button class="product-card" onclick={() => selected = product}><div class="product-art {product.color}" style:background-image={product.image ? `linear-gradient(#10111320,#10111320),url(${product.image})` : ''}><div class="art-grain"></div>{#if !product.image}<span class="card-glyph">{product.art}</span>{/if}<span class="art-label">{product.maker}</span><span class="card-bookmark">☆</span></div><div class="card-content"><div class="card-category">{product.category} <span>·</span> {product.kind}</div><div class="card-name">{product.name}</div><span class="card-maker vendor-link" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><div class="card-footer"><span>{product.size}</span><span class="card-arrow">↗</span></div></div></button>{/each}</div></section>{/each}</div>
    {:else}
      <section class="page-heading"><div><div class="eyebrow">YOUR SOUND, IN ONE PLACE</div><h1>{selectedVendor || (active === 'All library' ? 'Your library' : active)}</h1><p class="subheading">{selectedVendor ? `Products by ${selectedVendor}.` : 'Everything you need to make something great.'}</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{products.length}</span><span>products<br/>in your library</span></div></div></section>
      <div class="toolbar"><label class="search"><span class="search-icon">⌕</span><input bind:value={query} placeholder="Search products, developers..."/><kbd>⌘ K</kbd></label><div class="toolbar-right"><button class="filter-btn"><span>☷</span> Filters <i></i></button><span class="view-separator"></span><div class="view-switch"><button class:chosen={view==='grid'} aria-label="Grid view" onclick={() => view='grid'}>▦</button><button class:chosen={view==='list'} aria-label="List view" onclick={() => view='list'}>☰</button></div></div></div>
      <div class="results-line"><span><strong>{shown.length} products</strong>{active !== 'All library' ? ` in ${active}` : ''}</span><button class="sort-btn">Recently added <span>⌄</span></button></div>
      {#if view === 'grid'}<div class="product-grid">{#each shown as product (product.id)}<button class="product-card" onclick={() => selected = product}><div class="product-art {product.color}"><div class="art-grain"></div><span class="card-glyph">{product.art}</span><span class="art-label">{product.maker}</span><span class="card-bookmark">☆</span></div><div class="card-content"><div class="card-category">{product.category} <span>·</span> {product.kind}</div><div class="card-name">{product.name}</div><span class="card-maker vendor-link" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><div class="card-footer"><span>{product.size}</span><span class="card-arrow">↗</span></div></div></button>{/each}</div>
      {:else}<div class="list-wrap"><div class="list-head"><span>PRODUCT</span><span>CATEGORY</span><span>DEVELOPER</span><span>ARCHIVE SIZE</span></div>{#each shown as product (product.id)}<button class="list-row" onclick={() => selected = product}><span class="list-product"><i class="list-art {product.color}">{product.art}</i><span><strong>{product.name}</strong><small>{product.kind}</small></span></span><span>{product.category}</span><span class="table-vendor" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><span>{product.size}</span></button>{/each}</div>{/if}
      {#if shown.length === 0}<div class="empty-state"><div>⌕</div><h3>No products found</h3><p>Try a different search or category.</p></div>{/if}
      <footer class="page-footer"><span>Showing {shown.length} of {products.length} products</span><span>Library structure synced from your collection <i class="sync-dot"></i></span></footer>
    {/if}
  </main>
</div>
