<script>
  import { onMount } from 'svelte';
  import packageInfo from '../package.json';
  import { categories as seedCategories, demoRatingSeeds, products as seedProducts } from './catalog.js';
  import { eurToWholePounds } from './lib/currency.js';
  import { formatUkDate, formatVersionDate, parseUkDateToIso, versionCheckProblem } from './lib/version-check.js';
  import { auditMissing } from './lib/audit.js';
  import { orderProductsByCategory, sortCatalogProducts } from './lib/catalog-sort.js';
  import { renderInstructions } from './lib/instructions.js';
  import { demoCreatedAt, recentlyAddedNote, summarizeRecentlyAdded } from './lib/recently-added.js';
  import InstructionEditor from './lib/InstructionEditor.svelte';
  import { matchesSearch, normalizeSearchText, productSearchText } from './lib/search.js';
  import { categoryBarWidthPercent, featuredSnapshotDelta, splitLibraryCategories } from './lib/metrics-display.js';
  import GuidedTour from './lib/GuidedTour.svelte';
  import NotificationBell from './lib/NotificationBell.svelte';
  import TicketModal from './lib/TicketModal.svelte';
  import AdminTickets from './lib/AdminTickets.svelte';
  import WishList from './lib/WishList.svelte';
  import { createWishStore } from './lib/wishlist-client.js';
  import { buildTourSteps, hasCompletedTour, markTourCompleted } from './lib/tour.js';
  import {
    isOpenTicketStatus,
    isR2RReleaseGroup,
    statusLabel,
    TICKET_SAVED_MESSAGE,
    TICKET_UPDATED_MESSAGE
  } from './lib/tickets.js';

  export let catalog = { configured: false, products: [] };
  export let initialScanStatus = null;
  export let canScan = false;
  export let canEdit = false;
  export let role = null;
  export let userEmail = null;
  export let canPersonalize = false;
  export let canRaiseTicket = false;
  export let initialUnreadCount = 0;
  export let initialOpenTicketCount = 0;
  export let initialWishes = [];
  // The visit before this one (ISO timestamp or null), decided on the server.
  export let initialPreviousVisitAt = null;

  const RATINGS_VIEW_KEY = 'soundvault-ratings-view';
  const DEMO_RATINGS_KEY = 'soundvault-demo-ratings';

  // Demo community figures (seed + this browser's own rating) or a local overlay
  // for a real product seen in dev; the server's own rating fields are preserved
  // when a product comes from a configured library.
  function withDemoRatings(product, mine) {
    const seed = demoRatingSeeds[product.id];
    if (seed) {
      const count = seed.count + (mine ? 1 : 0);
      const sum = seed.sum + (mine || 0);
      return { ...product, myRating: mine ?? null, ratingAverage: count ? Math.round((sum / count) * 10) / 10 : null, ratingCount: count };
    }
    if (catalog.configured) return { ...product, myRating: mine ?? product.myRating ?? null };
    return { ...product, myRating: mine ?? null, ratingAverage: mine ?? null, ratingCount: mine ? 1 : 0 };
  }

  let ratingView = 'community';
  let ratingBusy = false;
  let demoMyRatings = {};
  let products = catalog.configured ? catalog.products : catalog.demoMode ? seedProducts : [];
  if (catalog.demoMode) products = products.map((product, index) => withDemoRatings({ ...product, createdAt: product.createdAt || demoCreatedAt(index) }, null));
  let categories = catalog.configured || !catalog.demoMode ? buildCategories(products) : seedCategories;
  let scanStatus = initialScanStatus || { configured: false, latest: null, lastSuccessfulAt: null };
  let scanMessage = '';
  let scanBusy = false;
  let imageFile = null;
  let imageAction = 'keep';
  let developers = [];
  let unmatched = [];
  let activeProducts = [];
  let reassignTargets = {};
  let unmatchedMode = false;
  let unmatchedMessage = '';
  let developerMode = false;
  let developerDraft = { id: '', name: '', website: '' };
  let developerMessage = '';
  let adminMode = false;
  let auditMode = false;
  let auditProducts = [];
  let auditShowIgnored = false;
  let auditMessage = '';
  let adminSection = 'currency';
  let currencyMessage = '';
  let personalAccounts = { allowedEmails: [], accounts: [] };
  let personalAccountMessage = '';
  let personalStatusBusy = false;
  let downloadMessage = '';
  let ticketsMode = false;
  let metricsMode = false;
  let recentMode = false;
  let metrics = null;
  let metricsBusy = false;
  let metricsError = '';
  let metricsScale = 'linear';
  let metricsSampleScale = 'linear';
  let wishMode = false; metricsMode = false; recentMode = false;
  let wishes = initialWishes;
  let wishMessage = '';
  let focusWishId = '';
  let adminTickets = [];
  let adminTicketCounts = { totalOpenCount: initialOpenTicketCount, openCount: 0, inProgressCount: 0, userOpenCount: 0, mineOpenCount: 0 };
  let ticketScope = 'all';
  let ticketStatusFilter = 'active';
  let adminTicketsLoading = false;
  let adminTicketsMessage = '';
  let focusTicketId = '';
  let ticketModalOpen = false;
  let ticketModalProduct = null;
  let ticketModalTicket = null;
  let ticketBanner = '';
  let ticketBannerProductId = null;
  let notifications = [];
  let unreadCount = initialUnreadCount;
  let notificationsOpen = false;
  let lightboxImage = null;

  $: isAuthenticatedTicketUser = role === 'admin' || role === 'user';
  $: canUseTickets = canRaiseTicket || isAuthenticatedTicketUser || Boolean(catalog.demoMode);
  $: canSeeAdminTickets = role === 'admin' || Boolean(catalog.demoMode);

  const DEMO_TICKETS_KEY = 'soundvault-demo-tickets';
  const DEMO_NOTIFICATIONS_KEY = 'soundvault-demo-notifications';

  function readDemoStorage(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  function writeDemoStorage(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read the selected screenshot.'));
      reader.readAsDataURL(file);
    });
  }

  $: isDemoViewer = !isAuthenticatedTicketUser && Boolean(catalog.demoMode);
  $: canUseWishes = isAuthenticatedTicketUser || Boolean(catalog.demoMode);
  $: canViewMetrics = isAuthenticatedTicketUser || Boolean(catalog.demoMode);
  $: wantedWishCount = wishes.filter((wish) => wish.status === 'wanted').length;
  $: wishStore = createWishStore({ demo: isDemoViewer, products, notify: pushDemoNotification });

  async function refreshWishes() {
    try {
      wishes = await wishStore.list();
      wishMessage = '';
    } catch (error) {
      wishMessage = error.message;
    }
  }

  // Refreshes after failures too, so a wish changed by someone else shows its current state.
  async function changeWishes(action) {
    try {
      await action(wishStore);
    } finally {
      await refreshWishes();
    }
  }

  async function openWishList(wishId = '') {
    closeNavigationDrawer();
    clearSelection();
    wishMode = true; recentMode = false;
    ticketsMode = false;
    auditMode = false;
    adminMode = false;
    developerMode = false;
    unmatchedMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    personalStatusFilter = '';
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    focusWishId = wishId;
    await refreshWishes();
  }

  function openRecentlyAdded() {
    closeNavigationDrawer(); clearSelection(); recentMode = true; personalStatusFilter = ''; active = 'All library'; activeGroupPath = []; selected = null; selectedVendor = ''; selectedReleaseGroup = ''; vendorMode = false; tagsMode = false; unmatchedMode = false; developerMode = false; adminMode = false; auditMode = false; ticketsMode = false; wishMode = false; metricsMode = false;
  }

  function openProductFromWish(productId) {
    const product = products.find((item) => item.id === productId);
    if (!product) return;
    wishMode = false; metricsMode = false; recentMode = false;
    selected = product;
  }

  function syncDemoState() {
    const storedTickets = readDemoStorage(DEMO_TICKETS_KEY, []);
    const storedNotes = readDemoStorage(DEMO_NOTIFICATIONS_KEY, []);
    const openByProduct = {};
    for (const ticket of storedTickets) {
      if (isOpenTicketStatus(ticket.status) && ticket.productId && !openByProduct[ticket.productId]) {
        openByProduct[ticket.productId] = ticket;
      }
    }
    products = products.map((product) => ({ ...product, myTicket: openByProduct[product.id] || null }));
    if (selected) selected = products.find((product) => product.id === selected.id) || selected;
    notifications = storedNotes;
    unreadCount = storedNotes.filter((item) => !item.readAt).length;
    const activeCount = storedTickets.filter((ticket) => isOpenTicketStatus(ticket.status)).length;
    const openCount = storedTickets.filter((ticket) => ticket.status === 'open').length;
    const inProgressCount = storedTickets.filter((ticket) => ticket.status === 'in_progress').length;
    const userOpenCount = storedTickets.filter((ticket) => isOpenTicketStatus(ticket.status) && ticket.reporterRole === 'user').length;
    const mineOpenCount = storedTickets.filter((ticket) => isOpenTicketStatus(ticket.status) && ticket.reporterRole !== 'user').length;
    adminTicketCounts = { totalOpenCount: activeCount, openCount, inProgressCount, userOpenCount, mineOpenCount };
    adminTickets = filterDemoTickets(storedTickets, ticketScope, ticketStatusFilter);
  }

  function filterDemoTickets(list, scope, status) {
    return list
      .filter((ticket) => {
        if (status === 'active' && !isOpenTicketStatus(ticket.status)) return false;
        if (status !== 'active' && status !== 'all' && ticket.status !== status) return false;
        if (scope === 'users' && ticket.reporterRole !== 'user') return false;
        if (scope === 'mine' && ticket.reporterRole === 'user') return false;
        return true;
      })
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  function pushDemoNotification({ kind, title, body, ticketId = null, productId = null, wishId = null }) {
    const notes = readDemoStorage(DEMO_NOTIFICATIONS_KEY, []);
    const note = {
      id: `demo-note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      title,
      body,
      ticketId,
      productId,
      wishId,
      createdBy: 'demo',
      readAt: null,
      createdAt: new Date().toISOString()
    };
    const next = [note, ...notes].slice(0, 40);
    writeDemoStorage(DEMO_NOTIFICATIONS_KEY, next);
    notifications = next;
    unreadCount = next.filter((item) => !item.readAt).length;
  }

  function applyTicketToProduct(ticket) {
    if (!ticket?.productId) return;
    const nextValue = isOpenTicketStatus(ticket.status) ? ticket : null;
    products = products.map((item) => (item.id === ticket.productId ? { ...item, myTicket: nextValue } : item));
    if (selected?.id === ticket.productId) selected = { ...selected, myTicket: nextValue };
  }

  async function refreshNotifications() {
    if (!isAuthenticatedTicketUser) {
      if (catalog.demoMode) syncDemoState();
      return;
    }
    try {
      const response = await fetch('/api/notifications');
      if (!response.ok) return;
      const result = await response.json();
      notifications = result.notifications || [];
      unreadCount = result.unreadCount || 0;
    } catch {
      // Keep the existing badge count if offline or temporarily unreachable.
    }
  }

  async function toggleNotificationsMenu() {
    themeMenuOpen = false;
    notificationsOpen = !notificationsOpen;
    if (notificationsOpen) await refreshNotifications();
  }

  async function markAllNotificationsAsRead() {
    if (!isAuthenticatedTicketUser) {
      const now = new Date().toISOString();
      const updated = notifications.map((item) => (item.readAt ? item : { ...item, readAt: now }));
      writeDemoStorage(DEMO_NOTIFICATIONS_KEY, updated);
      notifications = updated;
      unreadCount = 0;
      return;
    }
    try {
      const response = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true })
      });
      if (!response.ok) return;
      const now = new Date().toISOString();
      notifications = notifications.map((item) => (item.readAt ? item : { ...item, readAt: now }));
      unreadCount = 0;
    } catch {
      // Leave unread state unchanged on failure.
    }
  }

  async function selectNotification(item) {
    notificationsOpen = false;
    if (!item.readAt) {
      const now = new Date().toISOString();
      if (!isAuthenticatedTicketUser) {
        const updated = notifications.map((entry) => (entry.id === item.id ? { ...entry, readAt: now } : entry));
        writeDemoStorage(DEMO_NOTIFICATIONS_KEY, updated);
        notifications = updated;
        unreadCount = updated.filter((entry) => !entry.readAt).length;
      } else {
        try {
          const response = await fetch('/api/notifications/read', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: item.id })
          });
          if (response.ok) {
            const result = await response.json();
            notifications = notifications.map((entry) => (entry.id === item.id ? { ...entry, readAt: now } : entry));
            unreadCount = result.unreadCount;
          }
        } catch {
          // Non-fatal — still open the linked ticket if possible.
        }
      }
    }

    if (item.wishId) {
      await openWishList(item.wishId);
      return;
    }
    if (!item.ticketId) return;

    if (!isAuthenticatedTicketUser) {
      const stored = readDemoStorage(DEMO_TICKETS_KEY, []);
      const found = stored.find((ticket) => ticket.id === item.ticketId);
      if (!found) return;
      ticketModalProduct = products.find((product) => product.id === found.productId) || null;
      ticketModalTicket = found;
      ticketModalOpen = true;
      return;
    }

    try {
      const response = await fetch(`/api/tickets/${encodeURIComponent(item.ticketId)}`);
      if (!response.ok) return;
      const { ticket } = await response.json();
      if (role === 'admin' && ticket.reporterEmail !== userEmail) {
        focusTicketId = ticket.id;
        ticketScope = 'all';
        ticketStatusFilter = isOpenTicketStatus(ticket.status) ? 'active' : 'all';
        await openTicketsAdmin();
      } else {
        ticketModalProduct = products.find((product) => product.id === ticket.productId) || null;
        ticketModalTicket = ticket;
        ticketModalOpen = true;
      }
    } catch {
      // Non-fatal.
    }
  }

  function openProductTicketModal(product) {
    if (!canUseTickets || !product) return;
    ticketModalProduct = product;
    ticketModalTicket = product.myTicket || null;
    ticketModalOpen = true;
  }

  function closeTicketModal() {
    ticketModalOpen = false;
    ticketModalProduct = null;
    ticketModalTicket = null;
  }

  async function saveTicketFromModal({ operatingSystem, r2rToolsInstalled, description, newFiles }) {
    const isEditing = Boolean(ticketModalTicket);
    const product = ticketModalProduct;

    if (!isAuthenticatedTicketUser) {
      const stored = readDemoStorage(DEMO_TICKETS_KEY, []);
      const now = new Date().toISOString();
      const uploadedAttachments = [];
      for (const file of newFiles) {
        const dataUrl = await fileToDataUrl(file);
        uploadedAttachments.push({
          id: `demo-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || 'screenshot.jpg',
          sizeBytes: file.size,
          createdAt: now,
          url: dataUrl
        });
      }

      try {
        if (isEditing) {
          const updated = {
            ...ticketModalTicket,
            operatingSystem,
            r2rToolsInstalled,
            description,
            attachments: [...(ticketModalTicket.attachments || []), ...uploadedAttachments],
            updatedAt: now
          };
          writeDemoStorage(DEMO_TICKETS_KEY, stored.map((entry) => (entry.id === updated.id ? updated : entry)));
          syncDemoState();
          ticketModalTicket = updated;
          if (product?.id) {
            ticketBanner = TICKET_UPDATED_MESSAGE;
            ticketBannerProductId = product.id;
          }
        } else {
          const nextNum = stored.reduce((max, entry) => Math.max(max, entry.ticketNumber || 0), 0) + 1;
          const created = {
            id: `demo-ticket-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ticketNumber: nextNum,
            productId: product.id,
            productName: product.name,
            productActive: true,
            releaseGroup: product.releaseGroup || '',
            isR2R: isR2RReleaseGroup(product.releaseGroup || ''),
            reporterEmail: 'demo@example.invalid',
            reporterRole: 'admin',
            operatingSystem,
            r2rToolsInstalled,
            description,
            status: 'open',
            adminResponse: '',
            adminRespondedBy: '',
            adminRespondedAt: null,
            resolvedAt: null,
            attachments: uploadedAttachments,
            createdAt: now,
            updatedAt: now
          };
          writeDemoStorage(DEMO_TICKETS_KEY, [created, ...stored]);
          pushDemoNotification({
            kind: 'ticket_created',
            title: `Ticket #${created.ticketNumber} raised · ${product.name}`,
            body: 'In production, responses from the admin will notify you right here via the bell icon.',
            ticketId: created.id,
            productId: product.id
          });
          syncDemoState();
          ticketBanner = TICKET_SAVED_MESSAGE;
          ticketBannerProductId = product.id;
        }
      } catch {
        throw new Error('Browser storage is full. Try saving with a smaller or fewer JPG screenshot(s).');
      }
      closeTicketModal();
      return;
    }

    if (!isEditing) {
      const form = new FormData();
      form.append('ticket', JSON.stringify({
        productId: product.id,
        operatingSystem,
        r2rToolsInstalled,
        description
      }));
      for (const file of newFiles) form.append('images', file);
      const response = await fetch('/api/tickets', { method: 'POST', body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not raise ticket (${response.status}).`);
      applyTicketToProduct(result.ticket);
      ticketBanner = TICKET_SAVED_MESSAGE;
      ticketBannerProductId = product.id;
      closeTicketModal();
      await Promise.all([refreshNotifications(), role === 'admin' ? loadAdminTickets({ silent: true }) : Promise.resolve()]);
      return;
    }

    const updateResponse = await fetch(`/api/tickets/${encodeURIComponent(ticketModalTicket.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingSystem, r2rToolsInstalled, description })
    });
    const updateResult = await updateResponse.json().catch(() => ({}));
    if (!updateResponse.ok) throw new Error(updateResult.error || `Could not update ticket (${updateResponse.status}).`);
    let latest = updateResult.ticket;

    for (const file of newFiles) {
      const form = new FormData();
      form.append('image', file);
      const uploadResponse = await fetch(`/api/tickets/${encodeURIComponent(latest.id)}/attachments`, { method: 'POST', body: form });
      const uploadResult = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok) {
        applyTicketToProduct(latest);
        ticketModalTicket = latest;
        throw new Error(uploadResult.error || 'Ticket details saved, but a screenshot could not be attached.');
      }
      latest = uploadResult.ticket;
    }

    applyTicketToProduct(latest);
    if (latest.productId) {
      ticketBanner = TICKET_UPDATED_MESSAGE;
      ticketBannerProductId = latest.productId;
    }
    closeTicketModal();
    await Promise.all([refreshNotifications(), role === 'admin' ? loadAdminTickets({ silent: true }) : Promise.resolve()]);
  }

  async function removeTicketAttachmentFromModal(ticket, attachment) {
    if (!isAuthenticatedTicketUser) {
      const stored = readDemoStorage(DEMO_TICKETS_KEY, []);
      const updated = stored.map((entry) =>
        entry.id === ticket.id
          ? { ...entry, attachments: (entry.attachments || []).filter((item) => item.id !== attachment.id), updatedAt: new Date().toISOString() }
          : entry
      );
      writeDemoStorage(DEMO_TICKETS_KEY, updated);
      syncDemoState();
      ticketModalTicket = updated.find((entry) => entry.id === ticket.id) || null;
      return;
    }

    const response = await fetch(
      `/api/tickets/${encodeURIComponent(ticket.id)}/attachments/${encodeURIComponent(attachment.id)}`,
      { method: 'DELETE' }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Could not remove screenshot (${response.status}).`);
    applyTicketToProduct(result.ticket);
    ticketModalTicket = result.ticket;
    if (ticketsMode) await loadAdminTickets({ silent: true });
  }

  async function loadAdminTickets({ silent = false } = {}) {
    if (!isAuthenticatedTicketUser) {
      if (catalog.demoMode) syncDemoState();
      return;
    }
    if (role !== 'admin') return;
    if (!silent) {
      adminTicketsLoading = true;
      adminTicketsMessage = '';
    }
    try {
      const params = new URLSearchParams({ scope: ticketScope, status: ticketStatusFilter });
      const response = await fetch(`/api/admin/tickets?${params}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load tickets (${response.status}).`);
      adminTickets = result.tickets || [];
      if (result.counts) adminTicketCounts = result.counts;
    } catch (error) {
      if (!silent) adminTicketsMessage = error.message;
    } finally {
      if (!silent) adminTicketsLoading = false;
    }
  }

  async function openTicketsAdmin() {
    closeNavigationDrawer();
    clearSelection();
    ticketsMode = true; recentMode = false;
    wishMode = false; metricsMode = false; recentMode = false;
    auditMode = false;
    adminMode = false;
    developerMode = false;
    unmatchedMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    personalStatusFilter = '';
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    await loadAdminTickets();
  }

  async function changeAdminTicketFilter(nextScope, nextStatus) {
    ticketScope = nextScope;
    ticketStatusFilter = nextStatus;
    focusTicketId = '';
    await loadAdminTickets();
  }

  async function saveAdminTicketUpdate(ticket, { status, adminResponse }) {
    if (!isAuthenticatedTicketUser) {
      const stored = readDemoStorage(DEMO_TICKETS_KEY, []);
      const now = new Date().toISOString();
      const statusChanged = ticket.status !== status;
      const responseChanged = (ticket.adminResponse || '') !== adminResponse.trim();
      const updated = {
        ...ticket,
        status,
        adminResponse: adminResponse.trim(),
        adminRespondedAt: responseChanged ? (adminResponse.trim() ? now : null) : ticket.adminRespondedAt,
        resolvedAt: isOpenTicketStatus(status) ? null : (ticket.resolvedAt || now),
        updatedAt: now
      };
      writeDemoStorage(DEMO_TICKETS_KEY, stored.map((entry) => (entry.id === ticket.id ? updated : entry)));
      if ((statusChanged || responseChanged) && ticket.reporterRole === 'user') {
        pushDemoNotification({
          kind: 'ticket_response',
          title: `Ticket #${ticket.ticketNumber} (${ticket.productName}) — ${statusLabel(status)}`,
          body: updated.adminResponse || `Status updated to ${statusLabel(status)}.`,
          ticketId: ticket.id,
          productId: ticket.productId
        });
      }
      syncDemoState();
      return updated;
    }

    const response = await fetch(`/api/admin/tickets/${encodeURIComponent(ticket.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, adminResponse })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Could not save ticket update (${response.status}).`);
    if (result.counts) adminTicketCounts = result.counts;
    applyTicketToProduct(result.ticket);
    await loadAdminTickets({ silent: true });
    return result.ticket;
  }

  function openProductFromTicket(productId) {
    const product = products.find((item) => item.id === productId);
    if (!product) return;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    selected = product;
  }

  async function startArchiveDownload(product, file, event) {
    if (!role) return;
    event.preventDefault();
    downloadMessage = '';
    try {
      const response = await fetch('/api/me/product-download', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ productId: product.id })
      });
      if (!response.ok) throw new Error('Could not record download start. Please try again.');
      const result = await response.json();
      if (result.counts) {
        product.downloadCounts = result.counts;
        products = [...products];
        if (selected?.id === product.id) selected = { ...selected, downloadCounts: result.counts };
      }
      window.location.assign(file.downloadUrl);
    } catch (error) {
      downloadMessage = error.message || 'Could not start download. Please try again.';
    }
  }
  $: canUsePersonalTracking = canPersonalize || Boolean(catalog.demoMode);
  let tourOpen = false;
  let tourIndex = 0;
  let tourSteps = [];
  let tourSnapshot = null;
  let tourSampleProduct = null;

  const THEMES = [
    { id: 'studio', name: 'Studio', swatch: ['#101113', '#17181a', '#d0f276'] },
    { id: 'synthwave', name: 'Synthwave', swatch: ['#0c0a1a', '#161231', '#ff5fc8'] },
    { id: 'tape', name: 'Tape Deck', swatch: ['#151009', '#1f1810', '#f2b45c'] },
    { id: 'velvet', name: 'Velvet', swatch: ['#0a0d13', '#12161f', '#e8c86a'] },
    { id: 'daylight', name: 'Daylight', swatch: ['#f5f6f2', '#ffffff', '#41730b'] }
  ];
  let themeMenuOpen = false;
  let currentTheme = 'studio';

  function applyTheme(id) {
    currentTheme = id;
    themeMenuOpen = false;
    document.documentElement.setAttribute('data-theme', id);
    try {
      localStorage.setItem('soundvault-theme', id);
    } catch {
      /* storage unavailable */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#101113';
  }

  onMount(() => {
    const theme = document.documentElement.getAttribute('data-theme');
    if (theme && THEMES.some((entry) => entry.id === theme)) currentTheme = theme;
    const handleThemeKey = (event) => {
      if (event.key === 'Escape' && themeMenuOpen) themeMenuOpen = false;
      if (event.key === 'Escape' && lightboxImage) lightboxImage = null;
    };
    // Screenshots inside the rendered installation instructions open in the
    // existing lightbox. Delegation keeps the rendered HTML handler-free.
    const handleInstructionClick = (event) => {
      const image = event.target?.closest?.('.detail-page .installation-body img.instruction-image');
      if (!image) return;
      lightboxImage = { url: image.getAttribute('src'), name: image.getAttribute('alt') || 'Instruction screenshot' };
    };
    window.addEventListener('keydown', handleThemeKey);
    document.addEventListener('click', handleInstructionClick);
    return () => {
      window.removeEventListener('keydown', handleThemeKey);
      document.removeEventListener('click', handleInstructionClick);
    };
  });

  function pickTourSampleProduct() {
    if (tourSnapshot?.selected?.files?.length) return tourSnapshot.selected;
    return (
      products.find((product) => product.files?.some((file) => Boolean(file.downloadUrl))) ||
      products.find((product) => product.files?.length) ||
      products[0] ||
      null
    );
  }

  function applyTourStep(nextIndex) {
    const step = tourSteps[nextIndex];
    if (!step) return;
    tourIndex = nextIndex;
    clearSelection();
    unmatchedMode = false;
    developerMode = false;
    adminMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    personalStatusFilter = '';
    editing = false;
    folderImageModal = null;

    if (step.view === 'detail' && tourSampleProduct) {
      selected = tourSampleProduct;
      if (mobileViewport) mobileSidebarOpen = false;
    } else {
      selected = null;
      active = 'All library';
      activeGroupPath = [];
      query = '';
      tagFilters = [];
      if (step.openSidebar) {
        if (mobileViewport) mobileSidebarOpen = true;
        else sidebarCollapsed = false;
      } else if (mobileViewport) {
        mobileSidebarOpen = false;
      }
    }
  }

  function startTour() {
    if (tourOpen) return;
    tourSnapshot = {
      selected,
      active,
      activeGroupPath: [...activeGroupPath],
      query,
      tagFilters: [...tagFilters],
      personalStatusFilter,
      selectedVendor,
      selectedReleaseGroup,
      vendorMode,
      tagsMode,
      unmatchedMode,
      developerMode,
      adminMode,
      auditMode,
      ticketsMode,
      wishMode,
      metricsMode,
      recentMode,
      sidebarCollapsed,
      mobileSidebarOpen
    };
    tourSampleProduct = pickTourSampleProduct();
    const hasDownloads = Boolean(products.some((product) => product.files?.some((file) => Boolean(file.downloadUrl))));
    tourSteps = buildTourSteps({
      canUsePersonalTracking,
      canUseWishes,
      canUseTickets,
      // canEdit is admins in production and the editor in dev/demo preview.
      isAdmin: canEdit,
      hasDownloads,
      hasSampleProduct: Boolean(tourSampleProduct),
      hasProductFiles: Boolean(tourSampleProduct?.files?.length)
    });
    tourOpen = true;
    applyTourStep(0);
  }

  function nextTourStep() {
    if (tourIndex < tourSteps.length - 1) applyTourStep(tourIndex + 1);
    else closeTour();
  }

  function prevTourStep() {
    if (tourIndex > 0) applyTourStep(tourIndex - 1);
  }

  function closeTour() {
    tourOpen = false;
    markTourCompleted();
    if (tourSnapshot) {
      selected = tourSnapshot.selected;
      active = tourSnapshot.active;
      activeGroupPath = tourSnapshot.activeGroupPath;
      query = tourSnapshot.query;
      tagFilters = tourSnapshot.tagFilters;
      personalStatusFilter = tourSnapshot.personalStatusFilter;
      selectedVendor = tourSnapshot.selectedVendor;
      selectedReleaseGroup = tourSnapshot.selectedReleaseGroup;
      vendorMode = tourSnapshot.vendorMode;
      tagsMode = tourSnapshot.tagsMode;
      unmatchedMode = tourSnapshot.unmatchedMode;
      developerMode = tourSnapshot.developerMode;
      adminMode = tourSnapshot.adminMode;
      auditMode = tourSnapshot.auditMode;
      ticketsMode = tourSnapshot.ticketsMode;
      wishMode = tourSnapshot.wishMode;
      metricsMode = tourSnapshot.metricsMode;
      recentMode = tourSnapshot.recentMode;
      sidebarCollapsed = tourSnapshot.sidebarCollapsed;
      mobileSidebarOpen = tourSnapshot.mobileSidebarOpen;
      tourSnapshot = null;
    }
    tourSampleProduct = null;
  }

  onMount(() => {
    const timer = window.setTimeout(() => {
      if (!hasCompletedTour() && !editing && !folderImageModal) startTour();
    }, 350);
    return () => window.clearTimeout(timer);
  });

  onMount(() => {
    if (!catalog.demoMode) return;
    try {
      const saved = JSON.parse(localStorage.getItem('soundvault-demo-personal-statuses') || '{}');
      products = products.map((product) => ({ ...product, personalStatus: saved[product.id] || null }));
      if (selected) selected = products.find((product) => product.id === selected.id) || selected;
    } catch { /* Ignore invalid local preview data. */ }
    if (!isAuthenticatedTicketUser) syncDemoState();
  });

  onMount(() => {
    try {
      const savedView = localStorage.getItem(RATINGS_VIEW_KEY);
      if (savedView === 'mine' || savedView === 'community') ratingView = savedView;
    } catch { /* Ignore unavailable storage. */ }
    if (!catalog.demoMode) return;
    try {
      demoMyRatings = readDemoStorage(DEMO_RATINGS_KEY, {});
      products = products.map((product) => withDemoRatings(product, demoMyRatings[product.id] ?? null));
      if (selected) selected = products.find((product) => product.id === selected.id) || selected;
    } catch { /* Ignore invalid local preview data. */ }
  });

  async function loadPersonalAccounts() {
    personalAccountMessage = '';
    try {
      const response = await fetch('/api/admin/accounts');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load account settings.');
      personalAccounts = result;
    } catch (error) { personalAccountMessage = error.message; }
  }

  async function setPersonalAccount(email, enabled) {
    personalAccountMessage = '';
    try {
      const response = await fetch('/api/admin/accounts', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, enabled }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not update account.');
      await loadPersonalAccounts();
    } catch (error) { personalAccountMessage = error.message; }
  }

  async function setProductStatus(product, status) {
    if (!canUsePersonalTracking || personalStatusBusy) return;
    personalStatusBusy = true;
    try {
      if (catalog.demoMode && !canPersonalize) {
        const statuses = JSON.parse(localStorage.getItem('soundvault-demo-personal-statuses') || '{}');
        if (status) statuses[product.id] = status; else delete statuses[product.id];
        localStorage.setItem('soundvault-demo-personal-statuses', JSON.stringify(statuses));
        products = products.map((item) => item.id === product.id ? { ...item, personalStatus: status } : item);
        if (selected?.id === product.id) selected = { ...selected, personalStatus: status };
        return;
      }
      const response = await fetch('/api/me/product-status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: product.id, status }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not save product status.');
      products = products.map((item) => item.id === product.id ? { ...item, personalStatus: result.status } : item);
      if (selected?.id === product.id) selected = { ...selected, personalStatus: result.status };
      if (saveNotice) saveNotice = '';
    } catch (error) { saveNotice = error.message; }
    finally { personalStatusBusy = false; }
  }

  function setRatingView(view) {
    ratingView = view;
    try { localStorage.setItem(RATINGS_VIEW_KEY, view); } catch { /* Ignore unavailable storage. */ }
  }

  // Whole stars a card shows in the current view: the account's own rating, or
  // the community average rounded to the nearest star (empty when nobody rated).
  // The view is passed in so the template's dependency on ratingView is explicit.
  function ratingStarsFor(product, view) {
    if (view === 'mine') return product.myRating || 0;
    if (product.ratingCount > 0) return Math.round(product.ratingAverage);
    return 0;
  }

  function ratingTitleFor(product, view) {
    if (view === 'mine') return product.myRating ? `Your rating: ${product.myRating} of 5` : 'You have not rated this product';
    if (product.ratingCount > 0) return `${product.ratingAverage} average · ${product.ratingCount} rating${product.ratingCount === 1 ? '' : 's'}`;
    return 'No ratings yet';
  }

  function ratingSummaryText(product) {
    if (product.ratingCount > 0) return `${product.ratingAverage} average · ${product.ratingCount} rating${product.ratingCount === 1 ? '' : 's'} by the community`;
    return 'No ratings yet';
  }

  async function setProductRating(product, rating) {
    if (!canUsePersonalTracking || ratingBusy) return;
    ratingBusy = true;
    try {
      if (catalog.demoMode && !canPersonalize) {
        const next = { ...demoMyRatings };
        if (rating) next[product.id] = rating; else delete next[product.id];
        demoMyRatings = next;
        writeDemoStorage(DEMO_RATINGS_KEY, demoMyRatings);
        products = products.map((item) => item.id === product.id ? withDemoRatings(item, demoMyRatings[item.id] ?? null) : item);
        if (selected?.id === product.id) selected = products.find((item) => item.id === product.id) || selected;
        return;
      }
      const response = await fetch('/api/me/product-ratings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: product.id, rating }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not save rating.');
      const patch = { myRating: result.rating ?? null, ratingAverage: result.ratingAverage, ratingCount: result.ratingCount };
      products = products.map((item) => item.id === product.id ? { ...item, ...patch } : item);
      if (selected?.id === product.id) selected = { ...selected, ...patch };
      if (saveNotice) saveNotice = '';
    } catch (error) { saveNotice = error.message; }
    finally { ratingBusy = false; }
  }
  let backupState = { backups: [], running: false, intervalHours: 0, intervalOptions: {}, lastRunAt: null };
  let backupMessage = '';
  let releaseGroups = [];
  let releaseGroupDraft = { id: '', name: '' };
  let releaseGroupMessage = '';
  let tagsList = [];
  let tagFilters = [];
  let tagsMode = false;
  let tagQuery = '';
  let tagMessage = '';
  let tagBusy = false;
  let tagDraft = { id: '', name: '' };
  let tagAdminMessage = '';
  let selectedIds = [];
  let bulkMode = 'add';
  let bulkTags = [];
  const MAX_TAG_NAME_LENGTH = 40;
  let bulkQuery = '';
  let bulkBusy = false;
  let bulkMessage = '';
  let bulkError = '';
  let active = 'All library';
  let activeGroupPath = [];
  let personalStatusFilter = '';
  $: interestedCount = products.filter((product) => product.personalStatus === 'interested').length;
  $: installedCount = products.filter((product) => product.personalStatus === 'installed').length;
  let query = '';
  // Mobile keyboards (IME composition, autocorrect) can leave the bound value
  // behind the visible text; read the field directly so the filter always matches.
  function syncSearchFromInput(event) {
    query = event.currentTarget.value;
  }
  let searchInput;
  let view = 'grid';
  let listSortKey = 'product';
  let listSortDirection = 'asc';
  let vendorMode = false;
  let selectedVendor = '';
  let selectedReleaseGroup = '';
  let selected = null;
  let editing = false;
  let editDraft = {};
  let linkText = '';
  let saveNotice = '';
  let eurToGbpRate = '';
  let originalVersionCheckedOn = '';
  let versionDateError = '';
  let supportMessage = '';
  let supportUploading = false;
  let custom = {};
  let folderImages = catalog.folderImages || {};
  let folderImageModal = null;
  let folderImageFile = null;
  let folderImagePreview = '';
  let folderImageBusy = false;
  let folderImageMessage = '';
  let sidebarCollapsed = false;
  let mobileSidebarOpen = false;
  let mobileViewport = false;

  onMount(() => {
    const media = window.matchMedia('(max-width: 620px)');
    const syncViewport = () => {
      mobileViewport = media.matches;
      if (!mobileViewport) mobileSidebarOpen = false;
    };
    let touchStart = null;
    const handleTouchStart = (event) => {
      if (!media.matches || !event.touches.length) return;
      const touch = event.touches[0];
      const startsInNavigation = mobileSidebarOpen ? touch.clientX <= 320 : touch.clientX <= 64;
      touchStart = startsInNavigation ? { x: touch.clientX, y: touch.clientY } : null;
    };
    const handleTouchEnd = (event) => {
      if (!media.matches || !touchStart || !event.changedTouches.length) return;
      const start = touchStart;
      touchStart = null;
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      if (Math.abs(deltaX) < 56 || Math.abs(deltaY) > 72) return;
      if (mobileSidebarOpen && deltaX < 0) mobileSidebarOpen = false;
      else if (!mobileSidebarOpen && deltaX > 0) mobileSidebarOpen = true;
    };
    const handleSearchShortcut = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      searchInput?.focus();
      searchInput?.select();
    };

    syncViewport();
    media.addEventListener('change', syncViewport);
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('keydown', handleSearchShortcut);
    return () => {
      media.removeEventListener('change', syncViewport);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('keydown', handleSearchShortcut);
    };
  });

  function buildCategories(items) {
    const counts = new Map();
    for (const item of items) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return [
      { name: 'All library', icon: '▦', count: items.length },
      ...[...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, count], index) => ({
        name,
        count,
        icon: ['⌘', '♬', '▤', '◉', '⌁', '☷'][index % 6]
      }))
    ];
  }

  $: recentSummary = summarizeRecentlyAdded(products, initialPreviousVisitAt);
  $: recentRank = new Map(recentSummary.items.map((product, index) => [product.id, index]));

  $: shown = products.filter((product) => {
    const path = product.categoryPath || [];
    const inCurrentFolder = active === 'All library' || (
      path[0] === active &&
      activeGroupPath.length === path.length - 1 &&
      activeGroupPath.every((segment, index) => path[index + 1] === segment)
    );
    const matchesTags = tagFilters.every((name) => (product.tags || []).some((tag) => tag.name === name));
    const matchesPersonalStatus = !personalStatusFilter || product.personalStatus === personalStatusFilter;
    const matchesRecent = !recentMode || recentRank.has(product.id);
    const matchesReleaseGroup = !selectedReleaseGroup || (product.releaseGroup || '').toLowerCase() === selectedReleaseGroup.toLowerCase();
    return inCurrentFolder && (!selectedVendor || product.maker === selectedVendor) && matchesReleaseGroup && matchesTags && matchesPersonalStatus && matchesRecent &&
      matchesSearch(productSearchText(product), query);
  });
  $: sortedShown = recentMode
    ? [...shown].sort((left, right) => recentRank.get(left.id) - recentRank.get(right.id))
    : sortCatalogProducts(shown, listSortKey, listSortDirection);
  // Detail Previous/Next sequence: every product ordered by nav-bar category
  // (alphabetical), then by name within the category — independent of the
  // filters/search that happened to open the detail page.
  $: detailSequence = orderProductsByCategory(products);
  $: detailIndex = detailSequence.findIndex((product) => selected && product.id === selected.id);
  $: previousProduct = detailIndex > 0 ? detailSequence[detailIndex - 1] : null;
  $: nextProduct = detailIndex >= 0 && detailIndex < detailSequence.length - 1 ? detailSequence[detailIndex + 1] : null;
  $: vendors = [...new Set(products.map(p => p.maker).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $: tagFacets = (() => {
    const counts = new Map();
    for (const product of products) {
      for (const tag of product.tags || []) counts.set(tag.name, (counts.get(tag.name) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ name, count }));
  })();
  $: visibleTagFacets = tagFacets.filter((facet) =>
    matchesSearch(facet.name, query));
  $: querySuggestTags = (() => {
    const needle = normalizeSearchText(query);
    if (needle.length < 2) return [];
    return tagFacets
      .filter((facet) => matchesSearch(facet.name, query) && !tagFilters.includes(facet.name))
      .slice(0, 8);
  })();
  $: tagResults = products.filter((product) => {
    if (!tagFilters.every((name) => (product.tags || []).some((tag) => tag.name === name))) return false;
    return matchesSearch(productSearchText(product), query);
  });
  $: selectionMode = canEdit && view === 'list';
  $: allVisibleSelected = shown.length > 0 && shown.every((product) => selectedIds.includes(product.id));
  $: bulkQueryClean = bulkQuery.trim().replace(/\s+/g, ' ');
  $: bulkQueryMatch = knownTags.find((tag) => tag.name.toLowerCase() === bulkQueryClean.toLowerCase());
  $: bulkSuggestions = !bulkQueryClean ? [] : knownTags
    .filter((tag) => tag.name.toLowerCase().includes(bulkQueryClean.toLowerCase())
      && !bulkTags.some((chosen) => chosen.toLowerCase() === tag.name.toLowerCase()))
    .slice(0, 6);
  $: knownTags = tagsList.length
    ? tagsList
    : [...new Map(products.flatMap((product) => product.tags || []).map((tag) => [tag.name.toLowerCase(), tag])).values()]
      .sort((a, b) => a.name.localeCompare(b.name));
  $: tagQueryClean = tagQuery.trim().replace(/\s+/g, ' ');
  $: tagQueryMatch = knownTags.find((tag) => tag.name.toLowerCase() === tagQueryClean.toLowerCase());
  $: tagQueryIsNew = Boolean(tagQueryClean) && !tagQueryMatch &&
    !(editDraft.tags || []).some((tag) => tag.name.toLowerCase() === tagQueryClean.toLowerCase());
  $: tagSuggestions = (() => {
    const chosen = new Set((editDraft.tags || []).map((tag) => tag.name.toLowerCase()));
    return knownTags
      .filter((tag) => !chosen.has(tag.name.toLowerCase()) &&
        (!tagQueryClean || tag.name.toLowerCase().includes(tagQueryClean.toLowerCase())))
      .slice(0, 20);
  })();
  $: vendorProducts = vendors.map(name => {
    const vendorItems = products.filter(p => p.maker === name &&
      tagFilters.every((name) => (p.tags || []).some((tag) => tag.name === name)) &&
      matchesSearch(productSearchText(p), query));
    return { name, website: products.find((product) => product.maker === name && product.website)?.website || '', products: vendorItems };
  }).filter(v => v.products.length);
  $: childGroups = (() => {
    if (active === 'All library') return [];
    const counts = new Map();
    for (const product of products) {
      const path = product.categoryPath || [];
      if (path[0] !== active || path.length <= activeGroupPath.length + 1) continue;
      if (!activeGroupPath.every((segment, index) => path[index + 1] === segment)) continue;
      const name = path[activeGroupPath.length + 1];
      const entry = counts.get(name) || { name, count: 0, images: [] };
      entry.count += 1;
      if (product.image && entry.images.length < 4) entry.images.push(product.image);
      counts.set(name, entry);
    }
    return [...counts.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => {
        const folderPath = [active, ...activeGroupPath, entry.name].join('/');
        return { ...entry, path: folderPath, cover: folderImages[folderPath] || '' };
      });
  })();
  $: visibleFolders = childGroups.filter((child) => {
    return matchesSearch(child.name, query);
  });
  $: totalInView = shown.length + visibleFolders.reduce((sum, folder) => sum + folder.count, 0);
  $: eurRateNumber = Number(eurToGbpRate);
  $: eurConvertible = editDraft.currentValueGbp !== '' && editDraft.currentValueGbp != null &&
    Number.isFinite(Number(editDraft.currentValueGbp)) && Number.isFinite(eurRateNumber) && eurRateNumber > 0;

  onMount(() => {
    if (canEdit && !catalog.configured) {
      try {
        custom = JSON.parse(localStorage.getItem('soundvault-product-edits') || '{}');
        products = products.map((item) => ({ ...item, ...(custom[item.id] || {}) }));
      } catch {
        custom = {};
      }
    }

    const refresh = async () => {
      try {
        const [statusResponse, catalogResponse] = await Promise.all([
          fetch('/api/scan-status'),
          catalog.configured ? fetch('/api/catalog') : Promise.resolve(null)
        ]);
        if (statusResponse.ok) {
          const status = await statusResponse.json();
          scanStatus = status;
          canScan = status.canScan;
        }
        if (catalogResponse?.ok) {
          const result = await catalogResponse.json();
          products = result.products;
          categories = buildCategories(products);
          if (result.folderImages) folderImages = result.folderImages;
          if (selected) selected = products.find((product) => product.id === selected.id) || selected;
        }
        if (isAuthenticatedTicketUser) {
          await refreshNotifications();
          if (role === 'admin') await loadAdminTickets({ silent: true });
        }
      } catch {
        scanMessage = 'Could not refresh library status.';
      }
    };
    void refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  });

  function clearSearch() {
    query = '';
    searchInput?.focus();
  }

  function stepDetailProduct(delta) {
    const target = delta < 0 ? previousProduct : nextProduct;
    if (!target) return;
    editing = false;
    downloadMessage = '';
    saveNotice = '';
    selected = target;
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }

  function toggleListSort(key) {
    if (listSortKey === key) {
      listSortDirection = listSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      listSortKey = key;
      listSortDirection = 'asc';
    }
  }

  function listSortIndicator(key) {
    if (listSortKey !== key) return '↕';
    return listSortDirection === 'asc' ? '↑' : '↓';
  }

  function listSortLabel(key, label) {
    if (listSortKey !== key) return `${label}, not currently sorted. Activate to sort ascending.`;
    const current = listSortDirection === 'asc' ? 'ascending' : 'descending';
    const next = listSortDirection === 'asc' ? 'descending' : 'ascending';
    return `${label}, sorted ${current}. Activate to sort ${next}.`;
  }

  function toggleSidebar() {
    if (mobileViewport) {
      mobileSidebarOpen = !mobileSidebarOpen;
      return;
    }
    sidebarCollapsed = !sidebarCollapsed;
  }

  function closeNavigationDrawer() {
    mobileSidebarOpen = false;
  }

  function resetToLibrary() {
    clearSelection();
    selected = null;
    query = '';
    tagFilters = [];
    personalStatusFilter = '';
    active = 'All library';
    activeGroupPath = [];
    selectedVendor = ''; selectedReleaseGroup = '';
    vendorMode = false;
    tagsMode = false;
    unmatchedMode = false;
    developerMode = false;
    adminMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    editing = false;
    folderImageModal = null;
    folderImageFile = null;
    folderImagePreview = '';
    closeNavigationDrawer();
  }

  function scanHeading() {
    if (!scanStatus.configured) return catalog.demoMode ? 'Demo library' : 'Library not configured';
    if (scanStatus.latest?.status === 'running') return 'Scanning library';
    if (scanStatus.latest?.status === 'failed') return 'Scan needs attention';
    if (scanStatus.lastSuccessfulAt) return 'Library synced';
    return 'Waiting for first scan';
  }

  function scanSubtext() {
    if (!scanStatus.configured) return catalog.demoMode ? 'Sample catalogue data' : 'Mount a library directory to enable scans';
    if (scanStatus.latest?.status === 'running') return 'Reconciliation in progress';
    if (scanStatus.lastSuccessfulAt) return `Updated ${new Date(scanStatus.lastSuccessfulAt).toLocaleString()}`;
    return 'A scan will run automatically';
  }

  function formatCurrencyGbp(value) {
    if (value === null || value === undefined || value === '') return 'Not set';
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value);
  }

  function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
    return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  async function requestScan() {
    scanBusy = true;
    scanMessage = '';
    try {
      const response = await fetch('/api/admin/scan', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not start the scan (${response.status}).`);
      scanMessage = 'Library scan started.';
      scanStatus = { ...scanStatus, latest: { ...scanStatus.latest, status: 'running' } };
    } catch (error) {
      scanMessage = error.message;
    } finally {
      scanBusy = false;
    }
  }

  async function loadUnmatched() {
    try {
      const response = await fetch('/api/admin/unmatched');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load unmatched metadata.');
      unmatched = result.unmatched;
      activeProducts = result.activeProducts;
    } catch (error) {
      unmatchedMessage = error.message;
    }
  }

  async function openUnmatched() {
    closeNavigationDrawer();
    clearSelection();
    unmatchedMode = true; recentMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    adminMode = false;
    developerMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    unmatchedMessage = '';
    await loadUnmatched();
  }

  async function reassignProduct(item) {
    const activeProductId = reassignTargets[item.id];
    if (!activeProductId) {
      unmatchedMessage = 'Choose an active product first.';
      return;
    }
    unmatchedMessage = '';
    try {
      const response = await fetch(`/api/admin/unmatched/${encodeURIComponent(item.id)}/reassign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeProductId })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not reassign metadata (${response.status}).`);
      products = products.map((product) => product.id === result.product.id ? result.product : product);
      unmatchedMessage = `Metadata reassigned to ${result.product.name}.`;
      await loadUnmatched();
    } catch (error) {
      unmatchedMessage = error.message;
    }
  }

  async function openDeveloperManager() {
    closeNavigationDrawer();
    clearSelection();
    developerMode = true; recentMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    adminMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    unmatchedMode = false;
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    developerMessage = '';
    developerDraft = { id: '', name: '', website: '' };
    try {
      const response = await fetch('/api/admin/developers');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load developers (${response.status}).`);
      developers = result.developers;
    } catch (error) {
      developerMessage = error.message;
    }
  }

  function editDeveloper(developer) {
    developerDraft = { id: developer.id, name: developer.name, website: developer.website };
    developerMessage = '';
  }

  function cancelDeveloperEdit() {
    developerDraft = { id: '', name: '', website: '' };
    developerMessage = '';
  }

  async function saveDeveloper(event) {
    event.preventDefault();
    developerMessage = '';
    try {
      const editingDeveloper = Boolean(developerDraft.id);
      const response = await fetch(editingDeveloper
        ? `/api/admin/developers/${encodeURIComponent(developerDraft.id)}`
        : '/api/admin/developers', {
        method: editingDeveloper ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: developerDraft.name, website: developerDraft.website })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save developer (${response.status}).`);
      developerMessage = editingDeveloper ? 'Developer updated.' : 'Developer added.';
      developerDraft = { id: '', name: '', website: '' };
      await openDeveloperManager();
      developerMessage = editingDeveloper ? 'Developer updated.' : 'Developer added.';
    } catch (error) {
      developerMessage = error.message;
    }
  }

  async function deleteDeveloperRecord(developer) {
    if (!confirm(`Remove ${developer.name} from the developer list? Product metadata will be retained.`)) return;
    try {
      const response = await fetch(`/api/admin/developers/${encodeURIComponent(developer.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove developer (${response.status}).`);
      developers = developers.filter((item) => item.id !== developer.id);
      if (developerDraft.id === developer.id) cancelDeveloperEdit();
      developerMessage = 'Developer removed. Product metadata was retained.';
    } catch (error) {
      developerMessage = error.message;
    }
  }

  async function openReleaseGroupManager() {
    closeNavigationDrawer();
    adminMode = true; recentMode = false;
    adminSection = 'release-groups';
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    developerMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    unmatchedMode = false;
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    releaseGroupMessage = '';
    releaseGroupDraft = { id: '', name: '' };
    try {
      const response = await fetch('/api/admin/release-groups');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load release groups (${response.status}).`);
      releaseGroups = result.releaseGroups;
    } catch (error) {
      releaseGroupMessage = error.message;
    }
  }

  function editReleaseGroup(group) {
    releaseGroupDraft = { id: group.id, name: group.name };
    releaseGroupMessage = '';
  }

  async function saveReleaseGroup(event) {
    event.preventDefault();
    releaseGroupMessage = '';
    const isEditing = Boolean(releaseGroupDraft.id);
    try {
      const response = await fetch(isEditing
        ? `/api/admin/release-groups/${encodeURIComponent(releaseGroupDraft.id)}`
        : '/api/admin/release-groups', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: releaseGroupDraft.name })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save release group (${response.status}).`);
      releaseGroupDraft = { id: '', name: '' };
      await openReleaseGroupManager();
      releaseGroupMessage = isEditing ? 'Release group updated.' : 'Release group added.';
    } catch (error) {
      releaseGroupMessage = error.message;
    }
  }

  async function deleteReleaseGroupRecord(group) {
    if (!confirm(`Remove ${group.name} from the release-group list? Product names will be retained.`)) return;
    try {
      const response = await fetch(`/api/admin/release-groups/${encodeURIComponent(group.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove release group (${response.status}).`);
      releaseGroupMessage = 'Release group removed. Product metadata was retained.';
      await openReleaseGroupManager();
      releaseGroupMessage = 'Release group removed. Product metadata was retained.';
    } catch (error) {
      releaseGroupMessage = error.message;
    }
  }

  function toggleTagFilter(name) {
    tagFilters = tagFilters.includes(name)
      ? tagFilters.filter((item) => item !== name)
      : [...tagFilters, name];
  }

  function addTagFilter(name) {
    if (!tagFilters.includes(name)) tagFilters = [...tagFilters, name];
  }

  function clearTagFilters() {
    tagFilters = [];
  }

  function openTagsBrowser() {
    closeNavigationDrawer();
    clearSelection();
    personalStatusFilter = '';
    tagsMode = true; recentMode = false;
    query = '';
    vendorMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    selected = null;
    unmatchedMode = false;
    developerMode = false;
    adminMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    active = 'All library';
    activeGroupPath = [];
  }

  function browseTag(name) {
    closeNavigationDrawer();
    clearSelection();
    personalStatusFilter = '';
    addTagFilter(name);
    selected = null;
    tagsMode = true; recentMode = false;
    vendorMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    unmatchedMode = false;
    developerMode = false;
    adminMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    active = 'All library';
    activeGroupPath = [];
  }

  function addDraftTag(rawName) {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!name) return;
    const current = editDraft.tags || [];
    if (current.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
      tagMessage = 'That tag is already on this product.';
      tagQuery = '';
      return;
    }
    if (current.length >= 20) {
      tagMessage = 'A product can have at most 20 tags.';
      return;
    }
    const existing = knownTags.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
    editDraft = { ...editDraft, tags: [...current, { id: existing?.id || '', name: existing?.name || name }] };
    tagQuery = '';
    tagMessage = '';
  }

  function removeDraftTag(tag) {
    editDraft = { ...editDraft, tags: (editDraft.tags || []).filter((item) => item.name !== tag.name) };
    tagMessage = '';
  }

  function handleTagKeydown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (tagQueryMatch) {
      addDraftTag(tagQueryMatch.name);
      return;
    }
    if (tagQueryClean) tagMessage = `No tag matches “${tagQueryClean}”. Use Add to create it.`;
  }

  async function addNewTagFromQuery() {
    if (!tagQueryClean) return;
    if (role !== 'admin') {
      addDraftTag(tagQueryClean);
      return;
    }
    tagBusy = true;
    tagMessage = '';
    try {
      const response = await fetch('/api/admin/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: tagQueryClean })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not create the tag (${response.status}).`);
      tagsList = [...tagsList, result.tag].sort((a, b) => a.name.localeCompare(b.name));
      addDraftTag(result.tag.name);
    } catch (error) {
      tagMessage = error.message;
    } finally {
      tagBusy = false;
    }
  }

  async function loadTags() {
    tagAdminMessage = '';
    try {
      const response = await fetch('/api/admin/tags');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load tags (${response.status}).`);
      tagsList = result.tags;
    } catch (error) {
      tagAdminMessage = error.message;
    }
  }

  async function openTagManager() {
    closeNavigationDrawer();
    adminMode = true; recentMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    adminSection = 'tags';
    tagsMode = false;
    tagDraft = { id: '', name: '' };
    await loadTags();
  }

  function editTagRecord(tag) {
    tagDraft = { id: tag.id, name: tag.name };
    tagAdminMessage = '';
  }

  async function saveTagRecord(event) {
    event.preventDefault();
    tagAdminMessage = '';
    const isEditing = Boolean(tagDraft.id);
    const previousName = isEditing ? tagsList.find((tag) => tag.id === tagDraft.id)?.name : '';
    try {
      const response = await fetch(isEditing
        ? `/api/admin/tags/${encodeURIComponent(tagDraft.id)}`
        : '/api/admin/tags', {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: tagDraft.name })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save the tag (${response.status}).`);
      tagDraft = { id: '', name: '' };
      await loadTags();
      products = products.map((product) => ({
        ...product,
        tags: (product.tags || []).map((tag) => tag.id === result.tag.id ? { id: result.tag.id, name: result.tag.name } : tag)
      }));
      if (selected) selected = products.find((product) => product.id === selected.id) || selected;
      if (previousName) tagFilters = tagFilters.map((name) => name === previousName ? result.tag.name : name);
      tagAdminMessage = isEditing ? 'Tag updated.' : 'Tag added.';
    } catch (error) {
      tagAdminMessage = error.message;
    }
  }

  async function deleteTagRecord(tag) {
    if (!confirm(`Remove the ${tag.name} tag? It will be taken off every product, but product records stay.`)) return;
    tagAdminMessage = '';
    try {
      const response = await fetch(`/api/admin/tags/${encodeURIComponent(tag.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove the tag (${response.status}).`);
      products = products.map((product) => ({
        ...product,
        tags: (product.tags || []).filter((item) => item.id !== tag.id)
      }));
      if (selected) selected = products.find((product) => product.id === selected.id) || selected;
      tagFilters = tagFilters.filter((name) => name !== tag.name);
      tagDraft = { id: '', name: '' };
      await loadTags();
      tagAdminMessage = 'Tag removed.';
    } catch (error) {
      tagAdminMessage = error.message;
    }
  }

  function clearSelection() {
    selectedIds = [];
    bulkTags = [];
    bulkQuery = '';
    bulkMessage = '';
    bulkError = '';
  }

  function toggleSelection(id) {
    selectedIds = selectedIds.includes(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
    bulkMessage = '';
    bulkError = '';
    if (role === 'admin' && !tagsList.length) void loadTags();
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visible = new Set(shown.map((product) => product.id));
      selectedIds = selectedIds.filter((id) => !visible.has(id));
    } else {
      selectedIds = [...new Set([...selectedIds, ...shown.map((product) => product.id)])];
    }
    bulkMessage = '';
    bulkError = '';
    if (role === 'admin' && !tagsList.length) void loadTags();
  }

  function addBulkTag(rawName) {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (bulkTags.some((tag) => tag.toLowerCase() === name.toLowerCase())) {
      bulkQuery = '';
      return;
    }
    if (bulkTags.length >= 20) {
      bulkError = 'Choose at most 20 tags at a time.';
      return;
    }
    bulkTags = [...bulkTags, name];
    bulkQuery = '';
    bulkError = '';
  }

  function removeBulkTag(name) {
    bulkTags = bulkTags.filter((tag) => tag !== name);
  }

  function handleBulkKeydown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (bulkQueryMatch) {
      addBulkTag(bulkQueryMatch.name);
      return;
    }
    if (!bulkQueryClean) return;
    if (bulkQueryClean.length > MAX_TAG_NAME_LENGTH) {
      bulkError = `Tag names can be ${MAX_TAG_NAME_LENGTH} characters or fewer.`;
      return;
    }
    addBulkTag(bulkQueryClean);
  }

  async function applyBulkTags() {
    if (bulkBusy || !selectedIds.length) return;
    if (!bulkTags.length && bulkQueryMatch) addBulkTag(bulkQueryMatch.name);
    if (!bulkTags.length) {
      if (bulkQueryClean) bulkError = `No tag matches “${bulkQueryClean}”. Create it in Admin → Tags or the product editor first.`;
      return;
    }
    const tagsToApply = [...bulkTags];
    bulkError = '';
    const verb = bulkMode === 'add' ? 'Added' : 'Removed';

    if (role !== 'admin') {
      // Prototype mode keeps the same edits in this browser only.
      const touched = [];
      for (const id of selectedIds) {
        const product = products.find((item) => item.id === id);
        if (!product) continue;
        const current = (product.tags || []).map((tag) => tag.name);
        const next = bulkMode === 'add'
          ? [...current, ...tagsToApply.filter((name) => !current.some((existing) => existing.toLowerCase() === name.toLowerCase()))]
          : current.filter((name) => !tagsToApply.some((tag) => tag.toLowerCase() === name.toLowerCase()));
        custom[id] = { ...(custom[id] || {}), tags: next.map((name) => ({ id: '', name })) };
        touched.push(id);
      }
      products = products.map((product) => touched.includes(product.id)
        ? { ...product, tags: custom[product.id].tags }
        : product);
      if (selected) selected = products.find((product) => product.id === selected.id) || selected;
      try { localStorage.setItem('soundvault-product-edits', JSON.stringify(custom)); } catch { /* storage may be unavailable */ }
      bulkMessage = `${verb} ${tagsToApply.join(', ')} on ${touched.length} ${touched.length === 1 ? 'product' : 'products'} — this browser only; sign in as admin to write to the library.`;
      bulkTags = [];
      bulkQuery = '';
      return;
    }

    bulkBusy = true;
    try {
      const response = await fetch('/api/admin/tags/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: selectedIds,
          add: bulkMode === 'add' ? tagsToApply : [],
          remove: bulkMode === 'remove' ? tagsToApply : []
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not apply the tags (${response.status}).`);
      const notes = [`${verb} ${tagsToApply.join(', ')} on ${result.updated} ${result.updated === 1 ? 'product' : 'products'}.`];
      if (result.unchanged) notes.push(`${result.unchanged} already matched.`);
      if (result.created?.length) notes.push(`New ${result.created.length === 1 ? 'tag' : 'tags'}: ${result.created.join(', ')}.`);
      if (result.missing?.length) notes.push(`${result.missing.length} no longer active.`);
      if (result.created?.length) void loadTags();
      bulkMessage = notes.join(' ');
      bulkTags = [];
      bulkQuery = '';
      const catalogResponse = await fetch('/api/catalog');
      if (catalogResponse.ok) {
        const refreshed = await catalogResponse.json();
        products = refreshed.products;
        categories = buildCategories(products);
        if (refreshed.folderImages) folderImages = refreshed.folderImages;
        if (selected) selected = products.find((product) => product.id === selected.id) || selected;
        selectedIds = selectedIds.filter((id) => products.some((product) => product.id === id));
      }
    } catch (error) {
      bulkError = error.message;
    } finally {
      bulkBusy = false;
    }
  }

  function showPersonalStatuses(status) { closeNavigationDrawer(); clearSelection(); personalStatusFilter = status; active = 'All library'; activeGroupPath = []; selected = null; selectedVendor = ''; selectedReleaseGroup = ''; vendorMode = false; tagsMode = false; unmatchedMode = false; developerMode = false; adminMode = false; auditMode = false; ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false; }
  function category(name) { if (name === 'All library') { resetToLibrary(); return; } closeNavigationDrawer(); clearSelection(); personalStatusFilter = ''; active = name; activeGroupPath = []; selected = null; selectedVendor = ''; selectedReleaseGroup = ''; vendorMode = false; tagsMode = false; unmatchedMode = false; developerMode = false; adminMode = false; auditMode = false; ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false; }
  function openLibraryFolder(name) { closeNavigationDrawer(); clearSelection(); activeGroupPath = [...activeGroupPath, name]; selected = null; }
  function setLibraryFolderDepth(depth) { closeNavigationDrawer(); clearSelection(); activeGroupPath = activeGroupPath.slice(0, depth); selected = null; }
  function openVendors() { closeNavigationDrawer(); clearSelection(); personalStatusFilter = ''; vendorMode = true; recentMode = false; tagsMode = false; selectedVendor = ''; selectedReleaseGroup = ''; active = 'All library'; activeGroupPath = []; selected = null; unmatchedMode = false; developerMode = false; adminMode = false; auditMode = false; ticketsMode = false; wishMode = false; metricsMode = false; }
  function filterVendor(name) { closeNavigationDrawer(); clearSelection(); personalStatusFilter = ''; vendorMode = false; tagsMode = false; selectedVendor = name; selectedReleaseGroup = ''; active = 'All library'; activeGroupPath = []; selected = null; unmatchedMode = false; developerMode = false; adminMode = false; auditMode = false; ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false; }
  function filterReleaseGroup(name) { filterVendor(''); selectedReleaseGroup = name; }
  // Links on the product page show every match, so clear any search or tag filter left over from browsing.
  function browseFromProduct(applyFilter, name) { query = ''; tagFilters = []; applyFilter(name); window.scrollTo({ top: 0 }); }
  function clearLibraryFilters() { selectedVendor = ''; selectedReleaseGroup = ''; tagFilters = []; }
  async function beginEdit() {
    editDraft = {
      ...selected,
      // The date input needs ISO YYYY-MM-DD; convert any legacy dd/mm/yyyy value.
      date: parseUkDateToIso(selected.date || ''),
      releaseGroup: selected.releaseGroup || '',
      currentValueGbp: selected.currentValueGbp ?? '',
      testedInstall: Boolean(selected.testedInstall),
      versionCheckedOn: selected.versionCheckedOn || ''
    };
    originalVersionCheckedOn = selected.versionCheckedOn || '';
    versionDateError = '';
    supportMessage = '';
    tagQuery = '';
    tagMessage = '';
    tagBusy = false;
    linkText = (selected.links || []).join('\n');
    imageFile = null;
    imageAction = 'keep';
    editing = true;
    saveNotice = '';
    if (role === 'admin') {
      try {
        const [developerResponse, releaseGroupResponse, tagResponse, settingsResponse] = await Promise.all([
          fetch('/api/admin/developers'),
          fetch('/api/admin/release-groups'),
          fetch('/api/admin/tags'),
          fetch('/api/admin/settings')
        ]);
        if (developerResponse.ok) developers = (await developerResponse.json()).developers;
        if (releaseGroupResponse.ok) releaseGroups = (await releaseGroupResponse.json()).releaseGroups;
        if (tagResponse.ok) tagsList = (await tagResponse.json()).tags;
        if (settingsResponse.ok) {
          const settings = await settingsResponse.json();
          eurToGbpRate = settings.eurToGbpRate == null ? '' : String(settings.eurToGbpRate);
        }
      } catch {
        developers = [];
        releaseGroups = [];
        tagsList = [];
      }
    }
  }

  function convertEurToGbp() {
    if (!eurConvertible) return;
    editDraft.currentValueGbp = eurToWholePounds(editDraft.currentValueGbp, eurRateNumber);
  }

  $: metricsGrowthMax = metrics ? Math.max(1, ...metrics.growth.months.flatMap((entry) => [entry.added, entry.removed])) : 1;
  $: metricsSnapshotMonths = (() => {
    if (!metrics) return [];
    const byMonth = new Map();
    for (const snapshot of metrics.snapshots) byMonth.set(snapshot.takenAt.slice(0, 7), snapshot);
    return [...byMonth.entries()].map(([month, snapshot]) => ({ month, ...snapshot }));
  })();
  $: metricsSnapshotMax = metricsSnapshotMonths.reduce((max, entry) => Math.max(max, entry.filesBytes), 1);

  function formatCount(value) {
    return new Intl.NumberFormat('en-GB').format(value || 0);
  }

  function monthLabel(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  }

  $: metricsScaleValue = metricsScale;
  $: metricsCategoryWidths = (() => {
    const audioCategories = metricsLibraryGroups.audioSoftware;
    if (!audioCategories.length) return {};
    const max = audioCategories[0].filesBytes || 0;
    return Object.fromEntries(audioCategories.map((category) => [
      category.name,
      categoryBarWidthPercent(category.filesBytes, max, metricsScaleValue)
    ]));
  })();
  $: metricsSampleMax = metricsLibraryGroups.sampleLibraries.reduce((max, entry) => Math.max(max, entry.filesBytes), 0);
  $: metricsSampleScaleValue = metricsSampleScale;
  $: metricsSampleWidths = Object.fromEntries(metricsLibraryGroups.sampleLibraries.map((category) => [
    category.name,
    categoryBarWidthPercent(category.filesBytes, metricsSampleMax, metricsSampleScaleValue)
  ]));
  $: metricsLibraryGroups = splitLibraryCategories(metrics?.categories || []);

  function openMetricsProduct(entry) {
    const product = products.find((item) => item.id === entry.id);
    if (!product) return;
    metricsMode = false; recentMode = false;
    selected = product;
  }

  function parseDemoSize(label) {
    const match = String(label || '').trim().match(/^([\d,.]+)\s*(B|KB|MB|GB|TB)$/i);
    if (!match) return 0;
    const units = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4 };
    return Number(match[1].replace(/,/g, '')) * (1024 ** units[match[2].toUpperCase()]);
  }

  function buildDemoMetrics() {
    const categories = new Map();
    const developers = new Map();
    const enriched = [];
    let filesBytes = 0;
    let fileCount = 0;
    for (const product of products) {
      const bytes = parseDemoSize(product.size);
      const category = product.category || 'Uncategorized';
      const maker = product.maker || 'No developer';
      enriched.push({ id: product.id, name: product.name, category, maker, archiveBytes: bytes, filesBytes: bytes, fileCount: product.files?.length || 0 });
      filesBytes += bytes;
      fileCount += product.files?.length || 0;
      const categoryTotals = categories.get(category) || { name: category, products: 0, files: 0, archiveBytes: 0, filesBytes: 0 };
      categoryTotals.products += 1;
      categoryTotals.files += product.files?.length || 0;
      categoryTotals.archiveBytes += bytes;
      categoryTotals.filesBytes += bytes;
      categories.set(category, categoryTotals);
      const developerTotals = developers.get(maker) || { name: maker, products: 0, archiveBytes: 0, filesBytes: 0 };
      developerTotals.products += 1;
      developerTotals.archiveBytes += bytes;
      developerTotals.filesBytes += bytes;
      developers.set(maker, developerTotals);
    }
    const byFilesDesc = (left, right) => right.filesBytes - left.filesBytes || left.name.localeCompare(right.name);
    const monthKeys = [];
    const cursor = new Date();
    cursor.setUTCDate(1);
    for (let index = 0; index < 12; index += 1) {
      monthKeys.unshift(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`);
      cursor.setUTCMonth(cursor.getUTCMonth() - 1);
    }
    const months = monthKeys.map((month) => ({ month, added: 0, addedFilesBytes: 0, removed: 0, removedFilesBytes: 0, net: 0, activeProducts: null }));
    const sortedCategories = [...categories.values()].map((category) => ({ ...category, share: filesBytes ? category.filesBytes / filesBytes : 0 })).sort(byFilesDesc);
    const sortedDevelopers = [...developers.values()].sort(byFilesDesc);
    return {
      generatedAt: new Date().toISOString(),
      totals: {
        products: products.length, inactiveProducts: 0, archiveBytes: filesBytes, filesBytes, files: fileCount,
        categories: categories.size,
        developers: [...developers.keys()].filter((name) => name !== 'No developer').length,
        lastScanAt: scanStatus.lastSuccessfulAt || null, lastScanProducts: scanStatus.latest?.productsFound ?? null
      },
      categories: sortedCategories,
      developers: sortedDevelopers.slice(0, 10),
      developerCount: sortedDevelopers.length,
      largestProducts: [...enriched].sort(byFilesDesc).slice(0, 10),
      growth: { months, thisMonth: months[months.length - 1] },
      snapshots: []
    };
  }

  async function loadMetrics() {
    metricsError = '';
    if (catalog.demoMode) {
      metrics = buildDemoMetrics();
      return;
    }
    metricsBusy = true;
    try {
      const response = await fetch('/api/metrics');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load library metrics.');
      metrics = result.metrics;
    } catch (error) {
      metricsError = error.message;
    } finally {
      metricsBusy = false;
    }
  }

  async function openMetrics() {
    closeNavigationDrawer();
    clearSelection();
    metricsMode = true; recentMode = false;
    wishMode = false;
    ticketsMode = false;
    auditMode = false;
    adminMode = false;
    developerMode = false;
    unmatchedMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = '';
    selectedReleaseGroup = '';
    personalStatusFilter = '';
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    query = '';
    tagFilters = [];
    await loadMetrics();
  }

  async function openAudit() {
    closeNavigationDrawer(); clearSelection(); auditMode = true; recentMode = false; ticketsMode = false; wishMode = false; metricsMode = false; adminMode = false; developerMode = false; unmatchedMode = false; tagsMode = false; selected = null;
    await loadAudit();
  }
  async function loadAudit() {
    auditMessage = '';
    if (catalog.demoMode && role !== 'admin') {
      let ignored = {};
      try { ignored = JSON.parse(localStorage.getItem('soundvault-audit-ignored') || '{}'); } catch {}
      auditProducts = products.map((product) => ({ ...product, auditIgnored: Boolean(ignored[product.id]), missing: auditMissing(product) })).filter((product) => (auditShowIgnored || !product.auditIgnored) && (product.auditIgnored || product.missing.length));
      return;
    }
    try {
      const response = await fetch(`/api/admin/audit${auditShowIgnored ? '?includeIgnored=1' : ''}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load metadata audit.');
      auditProducts = result.products;
    } catch (error) { auditMessage = error.message; }
  }
  async function toggleAuditIgnored(product) {
    if (catalog.demoMode && role !== 'admin') {
      let ignored = {};
      try { ignored = JSON.parse(localStorage.getItem('soundvault-audit-ignored') || '{}'); } catch {}
      ignored[product.id] = !product.auditIgnored;
      localStorage.setItem('soundvault-audit-ignored', JSON.stringify(ignored));
      await loadAudit();
      return;
    }
    const response = await fetch('/api/admin/audit', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: product.id, ignored: !product.auditIgnored }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { auditMessage = result.error || 'Could not update audit status.'; return; }
    await loadAudit();
  }

  async function openAdmin(section = 'currency') {
    closeNavigationDrawer();
    clearSelection();
    adminMode = true; recentMode = false;
    auditMode = false;
    ticketsMode = false; wishMode = false; metricsMode = false; recentMode = false;
    adminSection = section;
    developerMode = false;
    vendorMode = false;
    tagsMode = false;
    selectedVendor = ''; selectedReleaseGroup = '';
    unmatchedMode = false;
    active = 'All library';
    activeGroupPath = [];
    selected = null;
    if (section === 'currency') await loadCurrencyRate();
    else if (section === 'release-groups') await openReleaseGroupManager();
    else if (section === 'tags') await openTagManager();
    else if (section === 'backups') await loadBackups();
    else if (section === 'accounts') await loadPersonalAccounts();
  }

  async function loadCurrencyRate() {
    currencyMessage = '';
    try {
      const response = await fetch('/api/admin/settings');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load the rate (${response.status}).`);
      eurToGbpRate = result.eurToGbpRate == null ? '' : String(result.eurToGbpRate);
    } catch (error) {
      currencyMessage = error.message;
    }
  }

  async function loadBackups() {
    try {
      const response = await fetch('/api/admin/backups');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not load backups (${response.status}).`);
      backupState = result;
    } catch (error) {
      backupMessage = error.message;
    }
  }

  async function runBackupNow() {
    backupMessage = '';
    const previousRun = backupState.lastRunAt;
    try {
      const response = await fetch('/api/admin/backups', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not start the backup (${response.status}).`);
      backupMessage = 'Backup started. This list updates when it finishes.';
      await pollBackups(previousRun, 60);
    } catch (error) {
      backupMessage = error.message;
    }
  }

  async function pollBackups(previousRun, attemptsLeft) {
    await loadBackups();
    if (backupState.running && attemptsLeft > 0) {
      setTimeout(() => pollBackups(previousRun, attemptsLeft - 1), 3000);
    } else if (!backupState.running) {
      backupMessage = backupState.lastRunAt !== previousRun ? 'Backup complete.' : 'The backup did not complete. Check the server logs and backup folder.';
    }
  }

  async function saveBackupSchedule(value) {
    backupMessage = '';
    try {
      const response = await fetch('/api/admin/backups/schedule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intervalHours: Number(value) })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save the schedule (${response.status}).`);
      backupMessage = 'Backup schedule saved.';
    } catch (error) {
      backupMessage = error.message;
    }
    await loadBackups();
  }

  async function saveEurToGbpRate() {
    const rate = Number(eurToGbpRate);
    const valid = eurToGbpRate !== '' && Number.isFinite(rate) && rate > 0;
    try {
      const response = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eurToGbpRate: valid ? rate : null })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save rate (${response.status}).`);
      eurToGbpRate = result.eurToGbpRate == null ? '' : String(result.eurToGbpRate);
      currencyMessage = valid ? 'Rate saved.' : 'Rate cleared. The € button is disabled until a rate is set.';
    } catch (error) {
      currencyMessage = error.message;
    }
  }

  async function saveEdit(event) {
    event.preventDefault();
    versionDateError = versionCheckProblem(editDraft.versionCheckedOn || '', originalVersionCheckedOn);
    if (versionDateError) return;
    editDraft.links = linkText.split('\n').map(x => x.trim()).filter(Boolean);
    if (role === 'admin') {
      const form = new FormData();
      form.append('metadata', JSON.stringify({
        description: editDraft.description || '',
        instructions: editDraft.instructions || '',
        softwareDate: editDraft.date || '',
        developerName: editDraft.maker || '',
        developerWebsite: editDraft.website || '',
        productWebsite: editDraft.productWebsite || '',
        releaseGroupName: editDraft.releaseGroup || '',
        // A cleared number input binds as null, and Number(null) is 0, so treat null like a blank field.
        currentValueGbp: (editDraft.currentValueGbp ?? '') === '' ? null : Number(editDraft.currentValueGbp),
        testedInstall: Boolean(editDraft.testedInstall),
        versionCheckedOn: editDraft.versionCheckedOn || '',
        relatedUrls: editDraft.links,
        tags: (editDraft.tags || []).map((tag) => tag.name),
        imageAction
      }));
      if (imageFile) form.append('image', imageFile);
      try {
        const response = await fetch(`/api/admin/products/${encodeURIComponent(selected.id)}`, { method: 'PUT', body: form });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not save product metadata.');
        selected = result.product;
        products = products.map((product) => product.id === selected.id ? selected : product);
        // New tag names are created server-side, so refresh the shared tag list for the picker.
        fetch('/api/admin/tags')
          .then(async (response) => { if (response.ok) tagsList = (await response.json()).tags; })
          .catch(() => {});
        editing = false;
        if (auditMode) { selected = null; await loadAudit(); }
        saveNotice = 'Changes saved to library';
        setTimeout(() => saveNotice = '', 2600);
      } catch (error) {
        saveNotice = error.message;
      }
      return;
    }

    selected = { ...selected, ...editDraft };
    products = products.map((product) => product.id === selected.id ? selected : product);
    custom[selected.id] = { ...editDraft };
    let saved = true;
    try { localStorage.setItem('soundvault-product-edits', JSON.stringify(custom)); } catch { saved = false; }
    editing = false;
    if (auditMode) { selected = null; await loadAudit(); }
    saveNotice = saved ? 'Changes saved in this browser' : 'Could not save edits in this browser';
    setTimeout(() => saveNotice = '', 2600);
  }

  function applyProductUpdate(product) {
    selected = product;
    products = products.map((item) => item.id === product.id ? product : item);
  }

  async function uploadSupportFile(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      supportMessage = 'Support files must be 10 MB or smaller.';
      return;
    }
    const form = new FormData();
    form.append('file', file);
    supportUploading = true;
    supportMessage = '';
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(selected.id)}/support`, { method: 'POST', body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not attach the file (${response.status}).`);
      applyProductUpdate(result.product);
      supportMessage = 'File attached.';
    } catch (error) {
      supportMessage = error.message;
    } finally {
      supportUploading = false;
    }
  }

  async function removeSupportFile(file) {
    if (!confirm(`Remove ${file.name}?`)) return;
    supportMessage = '';
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(selected.id)}/support/${encodeURIComponent(file.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove the file (${response.status}).`);
      applyProductUpdate(result.product);
      supportMessage = 'File removed.';
    } catch (error) {
      supportMessage = error.message;
    }
  }

  // Screenshot ids let the renderer report screenshots that were deleted after
  // the instructions were written. Demo seed products have no list at all.
  function instructionImageIds(product) {
    return Array.isArray(product?.instructionImages) ? product.instructionImages.map((image) => image.id) : null;
  }

  async function addInstructionImage(file) {
    if (!file) return { ok: false, error: 'Choose a JPG or PNG screenshot.' };
    if (file.size > 10 * 1024 * 1024) return { ok: false, error: 'Screenshots must be 10 MB or smaller.' };
    if (catalog.demoMode) {
      return { ok: false, error: 'Screenshot uploads need the deployed app: this preview has no upload storage.' };
    }
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch(`/api/admin/products/${encodeURIComponent(selected.id)}/instruction-images`, { method: 'POST', body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not upload the screenshot (${response.status}).`);
      applyProductUpdate(result.product);
      return { ok: true, image: result.image };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  async function removeInstructionImage(image) {
    if (catalog.demoMode) {
      return { ok: false, error: 'Screenshot uploads need the deployed app: this preview has no upload storage.' };
    }
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(selected.id)}/instruction-images/${encodeURIComponent(image.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove the screenshot (${response.status}).`);
      applyProductUpdate(result.product);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  function chooseImage(event) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (file.type !== 'image/jpeg' || file.size > 10 * 1024 * 1024) {
      alert('Choose a JPG image no larger than 10 MB.');
      event.currentTarget.value = '';
      return;
    }
    imageFile = file;
    imageAction = 'replace';
    const reader = new FileReader();
    reader.onload = () => editDraft.image = reader.result;
    reader.readAsDataURL(file);
  }

  function removeImage() {
    imageFile = null;
    imageAction = 'remove';
    editDraft.image = '';
  }

  function openFolderImageModal() {
    if (role !== 'admin' || !activeGroupPath.length) return;
    const folderPath = [active, ...activeGroupPath].join('/');
    folderImageModal = { path: folderPath, name: activeGroupPath.at(-1), cover: folderImages[folderPath] || '' };
    folderImageFile = null;
    folderImagePreview = '';
    folderImageMessage = '';
  }

  function closeFolderImageModal() {
    folderImageModal = null;
    folderImageFile = null;
    folderImagePreview = '';
    folderImageMessage = '';
  }

  function chooseFolderImage(event) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (file.type !== 'image/jpeg' || file.size > 10 * 1024 * 1024) {
      alert('Choose a JPG image no larger than 10 MB.');
      event.currentTarget.value = '';
      return;
    }
    folderImageFile = file;
    const reader = new FileReader();
    reader.onload = () => folderImagePreview = reader.result;
    reader.readAsDataURL(file);
  }

  async function saveFolderImage(event) {
    event.preventDefault();
    if (!folderImageModal || !folderImageFile) return;
    folderImageBusy = true;
    folderImageMessage = '';
    try {
      const form = new FormData();
      form.append('folderPath', folderImageModal.path);
      form.append('imageAction', 'replace');
      form.append('image', folderImageFile);
      const response = await fetch('/api/admin/folders/image', { method: 'PUT', body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not save the folder image (${response.status}).`);
      folderImages = { ...folderImages, [result.folderImage.path]: result.folderImage.url };
      closeFolderImageModal();
    } catch (error) {
      folderImageMessage = error.message;
    } finally {
      folderImageBusy = false;
    }
  }

  async function removeFolderImage() {
    if (!folderImageModal) return;
    if (!confirm('Remove the branded folder image? The folder card falls back to the automatic collage.')) return;
    folderImageBusy = true;
    folderImageMessage = '';
    try {
      const form = new FormData();
      form.append('folderPath', folderImageModal.path);
      form.append('imageAction', 'remove');
      const response = await fetch('/api/admin/folders/image', { method: 'PUT', body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not remove the folder image (${response.status}).`);
      const next = { ...folderImages };
      delete next[folderImageModal.path];
      folderImages = next;
      closeFolderImageModal();
    } catch (error) {
      folderImageMessage = error.message;
    } finally {
      folderImageBusy = false;
    }
  }

  function selectDeveloper(event) {
    const name = event.currentTarget.value.trim();
    if (name.toLowerCase() === (selected.maker || '').trim().toLowerCase()) return;
    const existing = developers.find((developer) => developer.name.toLowerCase() === name.toLowerCase());
    editDraft = { ...editDraft, maker: name, website: existing?.website || '' };
  }

</script>

<svelte:head><title>Soundvault — Audio Library</title><meta name="description" content="Your audio production library, beautifully organized." /></svelte:head>
<div class="app-shell" class:sidebar-collapsed={sidebarCollapsed} class:mobile-sidebar-open={mobileSidebarOpen}>
  {#if mobileSidebarOpen && mobileViewport}<button type="button" class="sidebar-scrim" aria-label="Close navigation" onclick={closeNavigationDrawer}></button>{/if}
  <aside class="sidebar" class:mobile-open={mobileSidebarOpen} aria-label="Primary navigation">
    <a class="brand" href="#top" onclick={resetToLibrary} aria-label="Soundvault — show all library" title="All library"><span class="brand-mark">s</span><span class="brand-wordmark"><span>soundvault<span class="brand-dot">.</span></span><small>v{packageInfo.version}</small></span></a>
    <button type="button" class="sidebar-toggle" onclick={toggleSidebar} aria-controls="soundvault-navigation" aria-expanded={mobileViewport ? mobileSidebarOpen : !sidebarCollapsed} aria-label={mobileViewport ? mobileSidebarOpen ? 'Hide navigation' : 'Show navigation' : sidebarCollapsed ? 'Expand navigation' : 'Hide navigation'} title={mobileViewport ? mobileSidebarOpen ? 'Hide navigation' : 'Show navigation' : sidebarCollapsed ? 'Expand navigation' : 'Hide navigation'}><span class="sidebar-toggle-desktop-glyph" aria-hidden="true">{sidebarCollapsed ? '>' : '<'}</span><span class="sidebar-toggle-mobile-glyph" aria-hidden="true">{mobileSidebarOpen ? '<' : '>'}</span><span class="sidebar-toggle-label" aria-hidden="true">Hide</span></button>
    <div class="nav-groups" id="soundvault-navigation">
      <section class="nav-group" aria-label="Filters">
        <div class="nav-label">FILTERS</div>
        <nav aria-label="Filters">
          <button type="button" class="nav-item" class:active={tagsMode} onclick={openTagsBrowser} aria-label="Tags" title="Tags" data-tour="tags-nav"><span class="nav-icon">⌗</span><span>Tags</span><span class="nav-count">{tagFacets.length}</span></button>
          {#if canUsePersonalTracking}<div class="tour-nav-pair" data-tour="personal-nav"><button type="button" class="nav-item" class:active={personalStatusFilter === 'interested'} onclick={() => showPersonalStatuses('interested')} aria-label="Pinned" title="Pinned"><span class="nav-icon">📌</span><span>Pinned</span><span class="nav-count">{interestedCount}</span></button><button type="button" class="nav-item" class:active={personalStatusFilter === 'installed'} onclick={() => showPersonalStatuses('installed')} aria-label="Installed" title="Installed"><span class="nav-icon">✓</span><span>Installed</span><span class="nav-count">{installedCount}</span></button></div>{/if}
        </nav>
      </section>
      {#if canUseWishes}<section class="nav-group" aria-label="Requests">
        <div class="nav-label">REQUESTS</div>
        <nav aria-label="Requests">
          <button type="button" class="nav-item" class:active={wishMode && !selected} onclick={() => openWishList()} aria-label="Wish list" title="Wish list" data-tour="wish-nav"><span class="nav-icon">☆</span><span>Wish list</span><span class="nav-count">{wantedWishCount}</span></button>
        </nav>
      </section>{/if}
      <section class="nav-group" aria-label="Library">
        <div class="nav-label">LIBRARY</div>
        <nav aria-label="Library" data-tour="library-nav">
          <button type="button" class="nav-item" class:active={!selected && !vendorMode && !tagsMode && !selectedVendor && !selectedReleaseGroup && !personalStatusFilter && !unmatchedMode && !developerMode && !adminMode && !auditMode && !ticketsMode && !wishMode && !recentMode && active === 'All library' && activeGroupPath.length === 0 && tagFilters.length === 0} onclick={resetToLibrary} aria-label="All library" title="All library"><span class="nav-icon">▦</span><span>All library</span><span class="nav-count">{products.length}</span></button>{#if products.length}<button type="button" class="nav-item" class:active={recentMode && !selected} onclick={openRecentlyAdded} aria-label="Recently added" title="Products added to the catalogue since your last visit"><span class="nav-icon">✦</span><span>Recently added</span><span class="nav-count">{recentSummary.items.length}</span></button>{/if}
          <button type="button" class="nav-item" class:active={vendorMode || !!selectedVendor} onclick={openVendors} aria-label="By developer" title="By developer"><span class="nav-icon">♙</span><span>By developer</span><span class="nav-count">{vendors.length}</span></button>{#if canViewMetrics}<button type="button" class="nav-item" class:active={metricsMode && !selected} onclick={openMetrics} aria-label="Library metrics" title="Library metrics" data-tour="metrics-nav"><span class="nav-icon">▥</span><span>Library metrics</span><span class="nav-count">{metrics?.totals.products ?? products.length}</span></button>{/if}
          {#each categories.filter(item => item.name !== 'All library') as item}<button type="button" class="nav-item" class:active={!selected && !vendorMode && !tagsMode && !selectedVendor && !selectedReleaseGroup && !personalStatusFilter && !unmatchedMode && !developerMode && !adminMode && !auditMode && !ticketsMode && !wishMode && !recentMode && active === item.name} onclick={() => category(item.name)} aria-label={item.name} title={item.name}><span class="nav-icon">{item.icon}</span><span>{item.name}</span><span class="nav-count">{item.count}</span></button>{/each}
        </nav>
      </section>
      {#if canScan || role === 'admin' || catalog.demoMode}<section class="nav-group" aria-label="Admin">
        <div class="nav-label">ADMIN</div>
        <nav aria-label="Admin" data-tour="admin-nav">
          {#if canSeeAdminTickets}<button type="button" class="nav-item" class:active={ticketsMode} onclick={openTicketsAdmin} aria-label="Tickets" title="Tickets"><span class="nav-icon">⚑</span><span>Tickets</span><span class="nav-count">{adminTicketCounts.totalOpenCount}</span></button>{/if}
          {#if role === 'admin' || catalog.demoMode}<button type="button" class="nav-item" class:active={auditMode} onclick={openAudit} aria-label="Metadata audit" title="Metadata audit"><span class="nav-icon">⌕</span><span>Metadata audit</span></button>{/if}
          {#if canScan}<button type="button" class="nav-item" class:active={unmatchedMode} onclick={openUnmatched} aria-label="Metadata review" title="Metadata review"><span class="nav-icon">⚑</span><span>Metadata review</span><span class="nav-count">{unmatched.length}</span></button>{/if}
          {#if role === 'admin'}<button type="button" class="nav-item" class:active={developerMode} onclick={openDeveloperManager} aria-label="Manage developers" title="Manage developers"><span class="nav-icon">♙</span><span>Manage developers</span><span class="nav-count">{developers.length}</span></button>{/if}
        </nav>
      </section>{/if}
    </div>
    <div class="sidebar-bottom"><div class="sync-card"><span class:syncing={scanStatus.latest?.status === 'running'} class:sync-error={scanStatus.latest?.status === 'failed'} class="sync-dot"></span><div><strong>{scanHeading()}</strong><small>{scanSubtext()}</small></div>{#if canScan}<button class="sync-trigger" aria-label="Rescan library" title="Rescan library now" disabled={scanBusy || scanStatus.latest?.status === 'running'} onclick={requestScan}>{scanBusy ? '…' : '↻'}</button>{:else}<span class="sync-arrows">↻</span>{/if}</div>{#if scanMessage}<small class="scan-message" role="status">{scanMessage}</small>{/if}<button type="button" class="profile" class:active={adminMode} title={role === 'admin' ? 'Open the admin panel' : undefined} aria-label={role === 'admin' ? 'Open the admin panel' : 'Studio library profile'} onclick={() => role === 'admin' && openAdmin('currency')}><span class="profile-avatar">JD</span><span><strong>{role === 'admin' ? 'Studio admin' : 'Studio library'}</strong><small>{role === 'admin' ? 'Administrator' : role === 'user' ? 'Standard user' : 'Prototype mode'}</small></span><span class="more">···</span></button></div>
  </aside>
  <main id="top" class="main">
    <header class="topbar"><div class="breadcrumbs"><span>Library</span><span class="slash">/</span><strong>{selected ? selected.name : wishMode ? 'Wish list' : ticketsMode ? 'Tickets' : auditMode ? 'Metadata audit' : metricsMode ? 'Library metrics' : recentMode ? 'Recently added' : personalStatusFilter === 'interested' ? 'Pinned' : personalStatusFilter === 'installed' ? 'Installed' : active}</strong></div><div class="top-actions">{#if canUseTickets}<NotificationBell notifications={notifications} unreadCount={unreadCount} open={notificationsOpen} onToggle={toggleNotificationsMenu} onClose={() => (notificationsOpen = false)} onSelect={selectNotification} onMarkAllRead={markAllNotificationsAsRead} />{/if}<button type="button" class="icon-btn help-btn" aria-label="Help — take a quick tour" title="Take a quick tour" data-tour="help-btn" onclick={startTour}>?</button><div class="theme-picker" data-tour="theme-picker"><button type="button" class="icon-btn theme-btn" aria-label="Theme" title="Change theme" aria-haspopup="menu" aria-expanded={themeMenuOpen} onclick={() => { notificationsOpen = false; themeMenuOpen = !themeMenuOpen; }}>◐</button>{#if themeMenuOpen}<button type="button" class="theme-menu-backdrop" aria-label="Close theme menu" onclick={() => (themeMenuOpen = false)}></button><div class="theme-menu" role="menu" aria-label="Theme"><div class="theme-menu-label">Theme</div>{#each THEMES as entry (entry.id)}<button type="button" class="theme-option" class:chosen={currentTheme === entry.id} role="menuitemradio" aria-checked={currentTheme === entry.id} onclick={() => applyTheme(entry.id)}><span class="theme-swatch" aria-hidden="true">{#each entry.swatch as swatchColor}<i style:background={swatchColor}></i>{/each}</span><span>{entry.name}</span>{#if currentTheme === entry.id}<span class="theme-check">✓</span>{/if}</button>{/each}</div>{/if}</div><span class="top-divider"></span><button class="user-mini">JD</button></div></header>
    {#if selected}
      <section class="detail-page"><div class="detail-topline"><button class="back-link" onclick={() => selected = null}>← <span>Back to library</span></button><div class="detail-actions">{#if saveNotice}<span class="save-notice">{saveNotice}</span>{/if}{#if canEdit}<button class="edit-product" data-tour="detail-edit" onclick={beginEdit}>✎ <span>Edit product</span></button>{/if}</div></div><div class="detail-pager"><button type="button" class="pager-btn" disabled={!previousProduct} onclick={() => stepDetailProduct(-1)} aria-label={previousProduct ? `Previous product: ${previousProduct.name}` : 'Previous product'} title={previousProduct ? previousProduct.name : ''}><span>← Previous</span>{#if previousProduct}<small>{previousProduct.name}</small>{/if}</button><span class="pager-position" aria-live="polite">{detailIndex >= 0 ? `${detailIndex + 1} of ${detailSequence.length} · ${selected.category}` : ''}</span><button type="button" class="pager-btn pager-next" disabled={!nextProduct} onclick={() => stepDetailProduct(1)} aria-label={nextProduct ? `Next product: ${nextProduct.name}` : 'Next product'} title={nextProduct ? nextProduct.name : ''}><span>Next →</span>{#if nextProduct}<small>{nextProduct.name}</small>{/if}</button></div><div class="detail-layout"><div class="detail-art {selected.color}">{#if selected.image}<img class="detail-product-image" src={selected.image} alt="{selected.name} product image"/>{:else}<div class="art-grain"></div><span class="detail-glyph">{selected.art}</span>{/if}</div><div class="detail-copy"><div class="eyebrow">{selected.category} <span>·</span> {selected.group}</div><h1>{selected.name}</h1>{#if canUsePersonalTracking || canUseTickets}<div class="personal-status-controls" aria-label="Your product status and support">{#if canUsePersonalTracking}<span>Your status</span>{#if selected.personalStatus === 'interested'}<button class="status-action selected" disabled={personalStatusBusy} onclick={() => setProductStatus(selected, null)} aria-label="Remove Pinned status">📌 Pinned · Clear</button>{:else}<button class="status-action" disabled={personalStatusBusy} onclick={() => setProductStatus(selected, 'interested')}>📌 Pinned</button>{/if}{#if selected.personalStatus === 'installed'}<button class="status-action selected" disabled={personalStatusBusy} onclick={() => setProductStatus(selected, null)} aria-label="Remove Installed status">✓ Installed · Clear</button>{:else}<button class="status-action" disabled={personalStatusBusy} onclick={() => setProductStatus(selected, 'installed')}>✓ Mark installed</button>{/if}{/if}{#if canUseTickets}<button type="button" class="status-action ticket-action-btn" data-tour="detail-ticket" class:ticket-has-spacer={canUsePersonalTracking} class:ticket-raised={Boolean(selected.myTicket)} onclick={() => openProductTicketModal(selected)}>⚑ {selected.myTicket ? 'Ticket raised' : 'Raise Ticket'}</button>{/if}</div>{/if}{#if canUsePersonalTracking}<div class="your-rating" aria-label="Your star rating"><span>Your rating</span><div class="rating-stars-input" role="group" aria-label="Rate this product">{#each [1, 2, 3, 4, 5] as star}<button type="button" class="rate-star" class:lit={star <= (selected.myRating || 0)} disabled={ratingBusy} aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`} title={`Rate ${star} star${star > 1 ? 's' : ''}`} onclick={() => setProductRating(selected, star)}>★</button>{/each}</div>{#if selected.myRating}<button type="button" class="clear-rating" disabled={ratingBusy} onclick={() => setProductRating(selected, null)}>Clear</button>{/if}<span class="rating-summary">{ratingSummaryText(selected)}</span></div>{/if}{#if ticketBanner && ticketBannerProductId === selected.id}<div class="ticket-confirmation" role="status"><span>{ticketBanner}</span><button type="button" class="ticket-banner-close" aria-label="Dismiss message" onclick={() => { ticketBanner = ''; ticketBannerProductId = null; }}>×</button></div>{/if}<p class="detail-maker"><button class="text-vendor-link" onclick={() => browseFromProduct(filterVendor, selected.maker)}>See other {selected.maker || 'developer'} apps in archive <span>↗</span></button></p><div class="detail-tags"><span>{selected.kind}</span>{#if selected.testedInstall}<span class="approved-badge" title="Tested successful install">✓ Approved</span>{/if}</div>{#if selected.tags?.length}<div class="detail-tag-badges">{#each selected.tags as tag (tag.name)}<button type="button" class="tag-badge detail-tag-badge" title={`Browse everything tagged ${tag.name}`} onclick={() => browseTag(tag.name)}>{tag.name}</button>{/each}</div>{/if}<p class="detail-description">{selected.description}</p><div class="detail-facts"><div><small>DEVELOPER</small><strong>{#if selected.maker}<button type="button" class="fact-link" title={`Show all products by ${selected.maker}`} onclick={() => browseFromProduct(filterVendor, selected.maker)}>{selected.maker}</button>{/if}</strong></div><div><small>VERSION DATE</small><strong>{selected.date ? formatVersionDate(selected.date) : 'Not set'}</strong></div><div><small>ARCHIVE SIZE</small><strong>{selected.size}</strong></div><div><small>RELEASE GROUP</small><strong>{#if selected.releaseGroup}<button type="button" class="fact-link" title={`Show all products from release group ${selected.releaseGroup}`} onclick={() => browseFromProduct(filterReleaseGroup, selected.releaseGroup)}>{selected.releaseGroup}</button>{:else}Not set{/if}</strong></div><div><small>CURRENT VALUE</small><strong>{formatCurrencyGbp(selected.currentValueGbp)}</strong></div></div><p class="version-check-line">{selected.versionCheckedOn ? `Last version date check ${formatUkDate(selected.versionCheckedOn)}` : 'Version date not yet checked'}</p>{#if selected.files?.length}<div class="detail-divider"></div><div class="tour-anchor-section" data-tour="detail-files"><div class="section-title">Files in this product</div>{#if selected.downloadCounts}<p class="download-count" aria-live="polite">{#if role === 'admin'}<strong>{selected.downloadCounts.total}</strong> download starts <span>·</span> You: <strong>{selected.downloadCounts.mine}</strong>{:else}<strong>{selected.downloadCounts.mine}</strong> download starts by you{/if}{#if selected.files.some((entry) => /\.(?:rar|r\d{2,})$/i.test(entry.name))}<small>Multipart parts clicked within 30 minutes count as one.</small>{/if}</p>{/if}{#if downloadMessage}<p class="download-error" role="alert">{downloadMessage}</p>{/if}<ul class="archive-files">{#each selected.files as file}<li><span>{file.relativePath || file.name}</span><div class="archive-file-actions"><small>{formatFileSize(file.sizeBytes)}</small>{#if file.downloadUrl}<a class="archive-download-btn" href={file.downloadUrl} rel="noopener noreferrer" aria-label={`Download ${file.name}`} onclick={(event) => startArchiveDownload(selected, file, event)}>⤓ Download</a>{/if}</div></li>{/each}</ul></div>{/if}<div class="detail-divider"></div><div class="section-title">About this product</div><p class="muted">Product notes and installation information can be added by an administrator.</p><div class="info-panels">{#if selected.productWebsite}<a class="info-panel" href={selected.productWebsite} target="_blank" rel="noopener noreferrer"><span class="panel-icon">↗</span><div><strong>Product website</strong><small>{selected.productWebsite}</small></div></a>{:else}<div class="info-panel"><span class="panel-icon">↗</span><div><strong>Product website</strong><small>Not added yet</small></div></div>{/if}<div class="info-panel"><span class="panel-icon">▶</span><div><strong>Related links</strong>{#if selected.links?.length}{#each selected.links as link}<a class="related-link" href={link} target="_blank" rel="noreferrer">{link}</a>{/each}{:else}<small>No links added yet</small>{/if}</div></div></div><details class="installation" data-tour="detail-install" open><summary class="section-title">Installation instructions</summary>{#if selected.instructions?.trim()}<div class="installation-body">{@html renderInstructions(selected.instructions, { productId: selected.id, imageIds: instructionImageIds(selected) })}</div>{:else}<p class="muted">No installation instructions added yet.</p>{/if}{#if selected.supportFiles?.length}<div class="support-buttons">{#each selected.supportFiles as file (file.id)}<a class="support-btn" href={file.url} download={file.name}>⤓ {file.name}</a>{/each}</div>{/if}</details></div></div></section>
      {#if canEdit && editing}<div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (editing = false)}><form class="edit-modal" onsubmit={saveEdit}><div class="modal-heading"><div><div class="eyebrow">ADMIN EDITOR</div><h2>Edit product</h2></div><button type="button" class="close-modal" onclick={() => editing = false}>×</button></div><div class="form-grid"><label class="form-field full">Product image <span class="field-hint">JPG only</span><input type="file" accept="image/jpeg,.jpg,.jpeg" onchange={chooseImage}/>{#if editDraft.image}<div class="image-preview"><img src={editDraft.image} alt="Product preview"/><button type="button" onclick={removeImage}>Remove image</button></div>{/if}</label><label class="form-field">Developer<input bind:value={editDraft.maker} list="developer-options" onchange={selectDeveloper} required/><datalist id="developer-options">{#each developers as developer}<option value={developer.name}></option>{/each}</datalist></label><label class="form-field">Release group<input bind:value={editDraft.releaseGroup} list="release-group-options" placeholder="e.g. Komplete 15"/><datalist id="release-group-options">{#each releaseGroups as releaseGroup}<option value={releaseGroup.name}></option>{/each}</datalist></label><div class="form-field full tag-field">Tags <span class="field-hint">Search and press Enter to add · at most 20 · new tags are saved to the tag list</span>{#if editDraft.tags?.length}<div class="tag-chip-row">{#each editDraft.tags as tag (tag.name)}<span class="tag-chip editable">{tag.name}{#if !tag.id}<small title="New tag — added to the tag list when you save">new</small>{/if}<button type="button" aria-label={`Remove ${tag.name}`} onclick={() => removeDraftTag(tag)}>×</button></span>{/each}</div>{/if}<div class="tag-input-row"><input bind:value={tagQuery} list="tag-options" placeholder="Start typing a tag…" oninput={() => tagMessage = ''} onkeydown={handleTagKeydown}/><datalist id="tag-options">{#each tagSuggestions as tag (tag.name)}<option value={tag.name}></option>{/each}</datalist>{#if tagQueryIsNew}<button type="button" class="tag-add-new" disabled={tagBusy} onclick={addNewTagFromQuery}>{tagBusy ? 'Adding…' : `+ Add “${tagQueryClean}”`}</button>{:else if tagQueryMatch}<button type="button" class="tag-add-new" onclick={() => addDraftTag(tagQueryMatch.name)}>+ Add “{tagQueryMatch.name}”</button>{/if}</div>{#if tagMessage}<span class="field-hint field-error">{tagMessage}</span>{/if}</div><label class="form-field">Version date<input type="date" bind:value={editDraft.date}/></label><label class="form-field">Version date checked <span class="field-hint">UK format · today or within the last month when first added or changed</span><input type="date" bind:value={editDraft.versionCheckedOn} oninput={() => versionDateError = ''}/>{#if versionDateError}<span class="field-error">{versionDateError}</span>{/if}</label><label class="form-field checkbox-field"><input type="checkbox" bind:checked={editDraft.testedInstall}/> Tested successful install</label><label class="form-field">Current value (£GBP)<span class="value-input-row"><input type="number" min="0" step="0.01" bind:value={editDraft.currentValueGbp} placeholder="e.g. 149.99"/>{#if role === 'admin'}<button type="button" class="eur-convert-btn" onclick={convertEurToGbp} disabled={!eurConvertible} title="Treat the entered amount as euros and convert it to whole pounds">€</button>{/if}</span></label><label class="form-field full">Description<textarea bind:value={editDraft.description} rows="3"></textarea></label><div class="form-field full"><span>Installation instructions</span><InstructionEditor bind:value={editDraft.instructions} productId={selected.id} images={selected.instructionImages || []} demo={Boolean(catalog.demoMode)} onAddImage={addInstructionImage} onRemoveImage={removeInstructionImage}/></div><div class="form-field full">Install instructions files <span class="field-hint">PDF, TXT or JPG downloads · 10 MB max each · named after the product automatically</span><input type="file" accept=".pdf,.txt,.jpg,.jpeg,application/pdf,text/plain,image/jpeg" disabled={supportUploading} onchange={uploadSupportFile}/>{#if selected.supportFiles?.length}<ul class="support-file-list">{#each selected.supportFiles as file (file.id)}<li><span>{file.name}</span><button type="button" onclick={() => removeSupportFile(file)}>Remove</button></li>{/each}</ul>{/if}{#if supportMessage}<span class="field-hint">{supportMessage}</span>{/if}</div><label class="form-field full">Vendor website <span class="field-hint">Shared across this developer's products</span><input type="url" bind:value={editDraft.website} placeholder="https://example.com"/></label><label class="form-field full">Product website <span class="field-hint">Link to this specific product on the developer's site</span><input type="url" bind:value={editDraft.productWebsite} placeholder="https://example.com/product"/></label><label class="form-field full">Related URLs <span class="field-hint">One URL per line (YouTube, product pages, and more)</span><textarea bind:value={linkText} rows="3" placeholder="https://www.youtube.com/watch?v=…"></textarea></label></div><div class="modal-footer"><span>{role === 'admin' ? 'Edits are saved to the library.' : 'Edits are currently saved in this browser only.'}</span><button type="button" class="cancel-btn" onclick={() => editing = false}>Cancel</button><button type="submit" class="save-btn">Save changes</button></div></form></div>{/if}
    {:else if wishMode}
      <WishList
        {wishes}
        {products}
        isAdmin={role === 'admin' || isDemoViewer}
        message={wishMessage}
        focusWishId={focusWishId}
        onSave={(wishId, input) => changeWishes((store) => store.save(wishId, input))}
        onRemove={(wish) => changeWishes((store) => store.remove(wish.id))}
        onInterest={(wish, interested) => changeWishes((store) => store.interest(wish.id, interested))}
        onStatus={(wish, input) => changeWishes((store) => store.status(wish.id, input))}
        onOpenProduct={openProductFromWish}
      />
    {:else if ticketsMode}
      <AdminTickets
        tickets={adminTickets}
        counts={adminTicketCounts}
        scope={ticketScope}
        statusFilter={ticketStatusFilter}
        currentEmail={userEmail || ''}
        focusTicketId={focusTicketId}
        message={adminTicketsMessage}
        loading={adminTicketsLoading}
        demoMode={Boolean(catalog.demoMode && !isAuthenticatedTicketUser)}
        onChangeFilter={changeAdminTicketFilter}
        onSaveUpdate={saveAdminTicketUpdate}
        onOpenProduct={openProductFromTicket}
        onOpenLightbox={(image) => (lightboxImage = image)}
      />
    {:else if auditMode}
      <section class="page-heading"><div><div class="eyebrow">ADMIN REVIEW</div><h1>Metadata audit</h1><p class="subheading">Complete the details that matter. Products disappear when every audited field is filled and at least one tag is assigned; ignoring affects this report only.</p></div><div class="heading-right"><label class="audit-toggle"><input type="checkbox" bind:checked={auditShowIgnored} onchange={loadAudit}/> Show ignored</label><div class="collection-stat"><span class="stat-number">{auditProducts.filter((product) => !product.auditIgnored).length}</span><span>products<br/>to review</span></div></div></section>
      {#if auditMessage}<p class="review-message" role="alert">{auditMessage}</p>{/if}
      {#if auditProducts.length}<div class="audit-list">{#each auditProducts as product (product.id)}<article class="audit-card"><div class="audit-product-head"><div>{#if product.image}<img class="audit-thumb" src={product.image} alt=""/>{:else}<span class="audit-thumb audit-empty">♫</span>{/if}<div><h2>{product.name}</h2><small>{product.category} · {product.maker || 'No developer'}</small></div></div></div><div class="audit-missing"><span class="eyebrow">MISSING INFORMATION</span><div class="audit-chips">{#each product.missing as field}<span class="audit-chip">{field}</span>{/each}{#if !product.missing.length}<span class="audit-chip audit-complete">Complete, but manually ignored</span>{/if}</div></div><div class="audit-actions"><button type="button" class="save-btn" onclick={() => { selected = product; void beginEdit(); }}>Edit details</button><button type="button" class="cancel-btn" onclick={() => toggleAuditIgnored(product)}>{product.auditIgnored ? 'Un-ignore' : 'Ignore in audit'}</button></div></article>{/each}</div>{:else}<div class="empty-state"><div>✓</div><h3>{auditShowIgnored ? 'Nothing to audit' : 'All caught up'}</h3><p>{auditShowIgnored ? 'No incomplete or ignored products are currently listed.' : 'Every product meets the audit criteria, or has been ignored. The library remains unchanged.'}</p></div>{/if}
    {:else if unmatchedMode}
      <section class="page-heading"><div><div class="eyebrow">ADMIN REVIEW</div><h1>Unmatched metadata</h1><p class="subheading">Metadata from moved or removed products stays here until you choose where it belongs.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{unmatched.length}</span><span>records<br/>to review</span></div></div></section>
      {#if unmatchedMessage}<p class="review-message" role="status">{unmatchedMessage}</p>{/if}
      {#if unmatched.length}<div class="unmatched-list">{#each unmatched as item (item.id)}<article class="unmatched-card"><div class="unmatched-record"><div class="eyebrow">UNMATCHED METADATA</div><h2>{item.name}</h2><p class="unmatched-path">{item.relativePath}</p>{#if item.developer}<p><strong>Developer</strong> · {item.developer}</p>{/if}{#if item.description}<p>{item.description}</p>{/if}<small>{item.files.length} files · {item.size} archive data{item.hasImage ? ' · image attached' : ''}</small></div><div class="unmatched-action"><label for={`target-${item.id}`}>Reassign metadata to</label><select id={`target-${item.id}`} value={reassignTargets[item.id] || ''} onchange={(event) => reassignTargets = { ...reassignTargets, [item.id]: event.currentTarget.value }}><option value="">Choose active product</option>{#each activeProducts as target}<option value={target.id}>{target.name} — {target.relativePath}</option>{/each}</select><button class="save-btn" disabled={!reassignTargets[item.id]} onclick={() => reassignProduct(item)}>Reassign metadata</button></div></article>{/each}</div>{:else if !unmatchedMessage}<div class="empty-state"><div>✓</div><h3>No unmatched metadata</h3><p>When a product path changes, saved notes will be kept here for review.</p></div>{/if}
    {:else if adminMode}
      <section class="page-heading"><div><div class="eyebrow">ADMINISTRATION</div><h1>Admin</h1><p class="subheading">Currency, release groups, tags, and backups for this library.</p></div></section>
      <nav class="admin-tabs" aria-label="Admin sections"><button class:active={adminSection === 'currency'} onclick={() => openAdmin('currency')}>Currency rate</button><button class:active={adminSection === 'release-groups'} onclick={() => openAdmin('release-groups')}>Release groups</button><button class:active={adminSection === 'tags'} onclick={() => openAdmin('tags')}>Tags</button><button class:active={adminSection === 'accounts'} onclick={() => openAdmin('accounts')}>User accounts</button><button class:active={adminSection === 'backups'} onclick={() => openAdmin('backups')}>Backups</button></nav>
      {#if adminSection === 'currency'}
        {#if currencyMessage}<p class="review-message" role="status">{currencyMessage}</p>{/if}
        <form class="developer-form" onsubmit={(event) => { event.preventDefault(); saveEurToGbpRate(); }}><div><label for="eur-gbp-rate">EUR → GBP rate</label><input id="eur-gbp-rate" type="number" min="0" step="0.0001" bind:value={eurToGbpRate} placeholder="e.g. 0.85"/></div><div class="developer-form-actions"><button class="save-btn" type="submit">Save rate</button></div></form>
        <p class="review-message">Used by the € button in the product editor. Example: at a rate of 0.85, €200 becomes £170. Converted values round to the nearest pound.</p>
      {:else if adminSection === 'release-groups'}
      {#if releaseGroupMessage}<p class="review-message" role="status">{releaseGroupMessage}</p>{/if}
      <form class="release-group-form" onsubmit={saveReleaseGroup}><div><label for="release-group-name">Release group name</label><input id="release-group-name" bind:value={releaseGroupDraft.name} required maxlength="160" placeholder="e.g. Komplete 15"/></div><div class="developer-form-actions"><button class="save-btn" type="submit">{releaseGroupDraft.id ? 'Save release group' : 'Add release group'}</button>{#if releaseGroupDraft.id}<button type="button" class="cancel-btn" onclick={() => releaseGroupDraft = { id: '', name: '' }}>Cancel</button>{/if}</div></form>
      {#if releaseGroups.length}<div class="developer-list">{#each releaseGroups as releaseGroup (releaseGroup.id)}<article class="developer-row"><div><strong>{releaseGroup.name}</strong><small>{releaseGroup.productCount} active {releaseGroup.productCount === 1 ? 'product' : 'products'}</small></div><div class="developer-actions"><button class="cancel-btn" onclick={() => editReleaseGroup(releaseGroup)}>Edit</button><button class="cancel-btn danger-btn" onclick={() => deleteReleaseGroupRecord(releaseGroup)}>Remove</button></div></article>{/each}</div>{:else if !releaseGroupMessage}<div class="empty-state"><div>▤</div><h3>No release groups yet</h3><p>Release group names are created when you save product metadata.</p></div>{/if}
      {:else if adminSection === 'tags'}
      {#if tagAdminMessage}<p class="review-message" role="status">{tagAdminMessage}</p>{/if}
      <form class="release-group-form" onsubmit={saveTagRecord}><div><label for="tag-name">Tag name</label><input id="tag-name" bind:value={tagDraft.name} required maxlength="40" placeholder="e.g. Reverb"/></div><div class="developer-form-actions"><button class="save-btn" type="submit">{tagDraft.id ? 'Save tag' : 'Add tag'}</button>{#if tagDraft.id}<button type="button" class="cancel-btn" onclick={() => tagDraft = { id: '', name: '' }}>Cancel</button>{/if}</div></form>
      <p class="review-message">Renaming a tag updates every product that uses it. Removing a tag takes it off every product, but the product records themselves are kept.</p>
      {#if tagsList.length}<div class="developer-list">{#each tagsList as tag (tag.id)}<article class="developer-row"><div><strong>{tag.name}</strong><small>{tag.productCount} active {tag.productCount === 1 ? 'product' : 'products'}</small></div><div class="developer-actions"><button class="cancel-btn" onclick={() => editTagRecord(tag)}>Edit</button><button class="cancel-btn danger-btn" onclick={() => deleteTagRecord(tag)}>Remove</button></div></article>{/each}</div>{:else if !tagAdminMessage}<div class="empty-state"><div>⌗</div><h3>No tags yet</h3><p>Add tags here, or from the product editor.</p></div>{/if}
      {:else if adminSection === 'accounts'}
        {#if personalAccountMessage}<p class="review-message" role="status">{personalAccountMessage}</p>{/if}
        <p class="review-message">Choose which emails already allowed by Cloudflare Access get personal product tracking. Other allowed visitors can still browse normally. Removing an account disables tracking but retains its saved statuses.</p>
        {#if personalAccounts.allowedEmails.length}<div class="developer-list">{#each personalAccounts.allowedEmails as email (email)}{@const account = personalAccounts.accounts.find((item) => item.email === email)}<article class="developer-row"><div><strong>{email}</strong><small>{account?.enabled ? 'Personal tracking enabled' : account ? 'Disabled · saved statuses retained' : 'Browsing access only'}</small></div><div class="developer-actions"><button class:save-btn={!account?.enabled} class:cancel-btn={account?.enabled} disabled={personalAccountMessage && !personalAccounts.allowedEmails.length} onclick={() => setPersonalAccount(email, !account?.enabled)}>{account?.enabled ? 'Disable tracking' : 'Enable tracking'}</button></div></article>{/each}</div>{:else}<div class="empty-state"><h3>No allowed email addresses found</h3><p>Add user emails to the Unraid template access configuration first.</p></div>{/if}
      {:else if adminSection === 'backups'}
        {#if backupMessage}<p class="review-message" role="status">{backupMessage}</p>{/if}
        <div class="backup-panel">
          <div class="backup-actions">
            <div><strong>Back up now</strong><small>Creates a snapshot of the database (metadata, developers, release groups, settings) and product images as one archive. The audio library itself is not copied.</small></div>
            <button class="save-btn" type="button" disabled={backupState.running} onclick={runBackupNow}>{backupState.running ? 'Backing up…' : 'Back up now'}</button>
          </div>
          <label class="backup-schedule">Automatic backups
            <select value={String(backupState.intervalHours)} onchange={(event) => saveBackupSchedule(event.currentTarget.value)}>
              {#each Object.entries(backupState.intervalOptions) as [hours, label]}<option value={hours}>{label}</option>{/each}
            </select>
          </label>
          <small class="backup-meta">Last backup: {backupState.lastRunAt ? new Date(backupState.lastRunAt).toLocaleString('en-GB') : 'never'}</small>
        </div>
        {#if backupState.backups.length}<div class="developer-list">{#each backupState.backups as backup (backup.name)}<article class="developer-row"><div><strong>{new Date(backup.createdAt).toLocaleString('en-GB')}</strong><small>{backup.name} · {(backup.sizeBytes / 1048576).toFixed(1)} MB</small></div><div class="developer-actions"><a class="cancel-btn backup-download" href={`/api/admin/backups/${encodeURIComponent(backup.name)}`} download>Download</a></div></article>{/each}</div>{:else}<div class="empty-state"><div>⤓</div><h3>No backups yet</h3><p>Use "Back up now" or choose an automatic schedule.</p></div>{/if}
      {/if}
    {:else if developerMode}
      <section class="page-heading"><div><div class="eyebrow">ADMIN SETTINGS</div><h1>Manage developers</h1><p class="subheading">Maintain reusable developer names and website details used by product records.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{developers.length}</span><span>developer<br/>records</span></div></div></section>
      {#if developerMessage}<p class="review-message" role="status">{developerMessage}</p>{/if}
      <form class="developer-form" onsubmit={saveDeveloper}><div><label for="developer-name">Developer name</label><input id="developer-name" bind:value={developerDraft.name} required maxlength="160"/></div><div><label for="developer-website">Developer website</label><input id="developer-website" type="url" bind:value={developerDraft.website} placeholder="https://example.com"/></div><div class="developer-form-actions"><button class="save-btn" type="submit">{developerDraft.id ? 'Save developer' : 'Add developer'}</button>{#if developerDraft.id}<button type="button" class="cancel-btn" onclick={cancelDeveloperEdit}>Cancel</button>{/if}</div></form>
      {#if developers.length}<div class="developer-list">{#each developers as developer (developer.id)}<article class="developer-row"><div><strong>{developer.name}</strong><a href={developer.website || undefined} target="_blank" rel="noreferrer">{developer.website || 'No website'}</a><small>{developer.productCount} active {developer.productCount === 1 ? 'product' : 'products'}</small></div><div class="developer-actions"><button class="cancel-btn" onclick={() => editDeveloper(developer)}>Edit</button><button class="cancel-btn danger-btn" onclick={() => deleteDeveloperRecord(developer)}>Remove</button></div></article>{/each}</div>{:else}<div class="empty-state"><div>♙</div><h3>No developer records yet</h3><p>Developer records are created when you save product metadata.</p></div>{/if}
    {:else if tagsMode}
      <section class="page-heading"><div><div class="eyebrow">BROWSE BY TAG</div><h1>Tags</h1><p class="subheading">Pick tags to narrow the library. Each extra tag stacks, drilling down to the products that carry all of them. Use the search box to find a tag by name.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{tagFacets.length}</span><span>tags<br/>in your library</span></div></div></section>
      <div class="toolbar toolbar-search"><div class="search"><span class="search-icon" aria-hidden="true">⌕</span><input bind:this={searchInput} bind:value={query} oninput={syncSearchFromInput} onchange={syncSearchFromInput} oncompositionend={syncSearchFromInput} aria-label="Search tags or products" placeholder="Search tags or products..."/><kbd>⌘ K</kbd>{#if query}<button type="button" class="search-clear" aria-label="Clear search" title="Clear search" onclick={clearSearch}>×</button>{/if}</div></div><div class="toolbar toolbar-controls"><div class="toolbar-right">{#if canUsePersonalTracking}<div class="view-switch rating-switch" role="group" aria-label="Star rating shown on cards"><button class:chosen={ratingView === 'community'} aria-label="Show the community average rating" title="Community average rating" onclick={() => setRatingView('community')}>Community</button><button class:chosen={ratingView === 'mine'} aria-label="Show my own rating" title="My rating" onclick={() => setRatingView('mine')}>Mine</button></div>{/if}{#if tagFilters.length || query}<button class="filter-btn" onclick={() => { tagFilters = []; query = ''; }}>Clear filters</button>{/if}</div></div>
      {#if tagFilters.length}<div class="tag-filter-row tag-active-row" aria-label="Active tag filters"><span class="tag-filter-label">Filtered by</span>{#each tagFilters as name (name)}<button type="button" class="tag-chip active" title={`Remove the ${name} filter`} onclick={() => toggleTagFilter(name)}>{name} ×</button>{/each}<button type="button" class="tag-chip tag-chip-clear" onclick={clearTagFilters}>Clear all</button></div>{/if}
      {#if visibleTagFacets.length}<div class="tag-directory" aria-label="All tags">{#each visibleTagFacets as facet (facet.name)}<button type="button" class="tag-tile" class:active={tagFilters.includes(facet.name)} title={tagFilters.includes(facet.name) ? `Remove the ${facet.name} filter` : `Add ${facet.name} to the filter`} onclick={() => toggleTagFilter(facet.name)}><strong>{facet.name}</strong><small>{facet.count} {facet.count === 1 ? 'product' : 'products'}</small></button>{/each}</div>{:else}<div class="empty-state"><div>⌗</div><h3>No tags match that search</h3><p>Shorten the search, or clear it to see every tag.</p></div>{/if}
      {#if tagFilters.length}
        <div class="results-line"><span><strong>{tagResults.length} products</strong> tagged {tagFilters.join(' + ')}</span></div>
        {#if tagResults.length}<div class="product-grid" aria-label="Products matching the selected tags">{#each tagResults as product (product.id)}<button class="product-card" onclick={() => selected = product}><div class="product-art {product.color}" style:background-image={product.image ? `linear-gradient(#10111320,#10111320),url(${product.image})` : ''}><div class="art-grain"></div>{#if !product.image}<span class="card-glyph">{product.art}</span>{/if}<span class="art-label">{product.maker}</span>{#if canUsePersonalTracking && product.personalStatus === 'interested'}<span class="personal-pin" role="img" aria-label="Pinned">📌</span>{:else if canUsePersonalTracking && product.personalStatus === 'installed'}<span class="installed-ribbon" role="img" aria-label="Installed">Installed</span>{/if}</div><div class="card-content"><div class="card-category">{product.category} <span>·</span> {product.kind}</div><div class="card-name">{product.name}</div><span class="card-maker vendor-link" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><div class="card-tags">{#each (product.tags || []).slice(0, 3) as tag (tag.name)}<span class="tag-badge" class:active={tagFilters.includes(tag.name)} role="button" tabindex="0" title={tagFilters.includes(tag.name) ? `Remove the ${tag.name} filter` : `Filter by ${tag.name}`} onclick={(event) => { event.stopPropagation(); toggleTagFilter(tag.name); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggleTagFilter(tag.name); } }}>{tag.name}</span>{/each}</div><div class="card-footer"><span>{product.size}</span><span class="card-footer-end"><span class="card-stars" role="img" aria-label={ratingTitleFor(product, ratingView)} title={ratingTitleFor(product, ratingView)}>{#each [1, 2, 3, 4, 5] as star}<span class="card-star" class:lit={star <= ratingStarsFor(product, ratingView)}>★</span>{/each}</span><span class="card-arrow">↗</span></span></div></div></button>{/each}</div>{:else}<div class="empty-state"><div>⌕</div><h3>No product carries every selected tag</h3><p>Remove a tag above to widen the results.</p></div>{/if}
      {:else}
        <p class="tag-hint">Select a tag to see its products. Add another tag to narrow them down.</p>
      {/if}
        {:else if metricsMode}
      <section class="page-heading"><div><div class="eyebrow">LIBRARY OVERVIEW</div><h1>Library metrics</h1><p class="subheading">How big the library is, what it is made of, and how it has been growing.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{metrics ? formatCount(metrics.totals.products) : '—'}</span><span>active<br/>products</span></div></div></section>
      {#if metricsError}<div class="empty-state"><div>!</div><h3>Could not load metrics</h3><p>{metricsError}</p><button type="button" class="save-btn" onclick={() => loadMetrics()}>Try again</button></div>{/if}
      {#if metricsBusy && !metrics}<div class="empty-state"><div>▥</div><h3>Loading metrics…</h3><p>Totalling catalogued files across the library.</p></div>{/if}
      {#if metrics}
        <div class="metrics-cards">
          <div class="metrics-card"><small>ON DISK (CATALOGUED FILES)</small><strong>{formatFileSize(metrics.totals.filesBytes)}</strong><span>Archives {formatFileSize(metrics.totals.archiveBytes)}</span></div>
          <div class="metrics-card"><small>ACTIVE PRODUCTS</small><strong>{formatCount(metrics.totals.products)}</strong><span>{formatCount(metrics.totals.inactiveProducts)} inactive records</span></div>
          <div class="metrics-card"><small>CATALOGUED FILES</small><strong>{formatCount(metrics.totals.files)}</strong><span>in active products</span></div>
          <div class="metrics-card"><small>CATEGORIES</small><strong>{formatCount(metrics.totals.categories)}</strong><span>from {formatCount(metrics.totals.developers)} developers</span></div>
          <div class="metrics-card"><small>LAST SCAN</small><strong>{metrics.totals.lastScanAt ? new Date(metrics.totals.lastScanAt).toLocaleDateString('en-GB') : 'Not scanned yet'}</strong><span>{metrics.totals.lastScanProducts ?? '—'} products found</span></div>
        </div>

                        <section class="metrics-panel" aria-label="Sample libraries">
          <div class="metrics-panel-head"><div><h2>Sample libraries</h2><p class="muted">Drums and Native Instruments only, scaled to the larger of the two so they do not dominate the Audio software card below. Use Log if one pulls far ahead of the other.</p></div><div class="bulk-mode" role="group" aria-label="Sample libraries bar scale"><button type="button" class:active={metricsSampleScale === 'linear'} aria-pressed={metricsSampleScale === 'linear'} onclick={() => metricsSampleScale = 'linear'}>Linear</button><button type="button" class:active={metricsSampleScale === 'log'} aria-pressed={metricsSampleScale === 'log'} onclick={() => metricsSampleScale = 'log'}>Log</button></div></div>
          {#if metricsLibraryGroups.sampleLibraries.length}
            <div class="metrics-bars">{#each metricsLibraryGroups.sampleLibraries as category (category.name)}{@const delta = featuredSnapshotDelta(metrics.snapshots, category.name)}<div class="metrics-bar-row"><span class="metrics-bar-name"><strong>{category.name}</strong><small>{formatCount(category.products)} products · archives {formatFileSize(category.archiveBytes)}{#if delta} · recorded since {new Date(delta.fromTakenAt).toLocaleDateString('en-GB')}: {delta.deltaBytes >= 0 ? '+' : '−'}{formatFileSize(Math.abs(delta.deltaBytes))}{#if delta.percent !== null} ({delta.percent >= 0 ? '+' : '−'}{Math.abs(delta.percent).toFixed(Math.abs(delta.percent) >= 100 ? 0 : 1)}%){/if}{/if}</small></span><span class="metrics-bar-track"><span class="metrics-bar-fill" style:width={`${metricsSampleWidths[category.name] ?? 0}%`}></span></span><span class="metrics-bar-value">{formatFileSize(category.filesBytes)} <small>{Math.round(category.share * 100)}%</small></span></div>{/each}</div>
          {:else}<p class="muted">No Drums or Native Instruments categories in the library.</p>{/if}
        </section>

        <section class="metrics-panel" aria-label="Audio software">
          <div class="metrics-panel-head"><div><h2>Audio software</h2><p class="muted">Every category except Drums and Native Instruments (in Sample libraries above), largest first.</p></div><div class="bulk-mode" role="group" aria-label="Category bar scale"><button type="button" class:active={metricsScale === 'linear'} aria-pressed={metricsScale === 'linear'} onclick={() => metricsScale = 'linear'}>Linear</button><button type="button" class:active={metricsScale === 'log'} aria-pressed={metricsScale === 'log'} onclick={() => metricsScale = 'log'}>Log</button></div></div>
          {#if metricsLibraryGroups.audioSoftware.length}
            <div class="metrics-bars">{#each metricsLibraryGroups.audioSoftware as category (category.name)}<div class="metrics-bar-row"><span class="metrics-bar-name"><strong>{category.name}</strong><small>{formatCount(category.products)} products · archives {formatFileSize(category.archiveBytes)}</small></span><span class="metrics-bar-track"><span class="metrics-bar-fill" style:width={`${metricsCategoryWidths[category.name] ?? 0}%`}></span></span><span class="metrics-bar-value">{formatFileSize(category.filesBytes)} <small>{Math.round(category.share * 100)}%</small></span></div>{/each}</div>
            <p class="muted metrics-note">Bars are scaled within this card (largest category = full width), so excluding Drums and Native Instruments lets the remaining categories use the full width. Percentages are each category’s share of the whole library. “On disk” sums every catalogued file, so extracted libraries count at full size; the backup folder inside the library and hidden files are excluded by the scanner.</p>
          {:else}<p class="muted">No categories outside Sample libraries yet.</p>{/if}
        </section>

        <section class="metrics-panel" aria-label="Growth by month">
          <div class="metrics-panel-head"><div><h2>Growth by month</h2><p class="muted">Products added and removed in each of the last 12 months.</p></div></div>
          <div class="metrics-cards metrics-growth-cards">
            <div class="metrics-card"><small>ADDED IN {monthLabel(metrics.growth.thisMonth.month).toUpperCase()}</small><strong>+{formatCount(metrics.growth.thisMonth.added)}</strong><span>{formatFileSize(metrics.growth.thisMonth.addedFilesBytes)} on disk</span></div>
            <div class="metrics-card"><small>REMOVED IN {monthLabel(metrics.growth.thisMonth.month).toUpperCase()}</small><strong>−{formatCount(metrics.growth.thisMonth.removed)}</strong><span>{formatFileSize(metrics.growth.thisMonth.removedFilesBytes)} on disk</span></div>
            <div class="metrics-card"><small>NET THIS MONTH</small><strong>{metrics.growth.thisMonth.net >= 0 ? '+' : '−'}{formatCount(Math.abs(metrics.growth.thisMonth.net))}</strong><span>{formatCount(metrics.growth.thisMonth.activeProducts ?? 0)} active products</span></div>
          </div>
          <div class="metrics-growth-chart" role="img" aria-label="Monthly added and removed products for the last 12 months">{#each metrics.growth.months as entry (entry.month)}<div class="metrics-growth-col"><div class="metrics-growth-pair"><span class="metrics-growth-bar added" style:height={`${metricsGrowthMax ? (entry.added / metricsGrowthMax) * 100 : 0}%`} title={`${monthLabel(entry.month)}: ${entry.added} added`}></span><span class="metrics-growth-bar removed" style:height={`${metricsGrowthMax ? (entry.removed / metricsGrowthMax) * 100 : 0}%`} title={`${monthLabel(entry.month)}: ${entry.removed} removed`}></span></div><small>{monthLabel(entry.month)}</small></div>{/each}</div>
          <p class="metrics-legend"><span><i class="legend-dot added-dot"></i>Added</span><span><i class="legend-dot removed-dot"></i>Removed</span></p>
          <div class="metrics-table-wrap"><table class="metrics-table"><thead><tr><th>Month</th><th>Added</th><th>Added size</th><th>Removed</th><th>Removed size</th><th>Net</th><th>Active products (month end)</th></tr></thead><tbody>{#each metrics.growth.months as entry (entry.month)}<tr><td>{monthLabel(entry.month)}</td><td>{formatCount(entry.added)}</td><td>{formatFileSize(entry.addedFilesBytes)}</td><td>{formatCount(entry.removed)}</td><td>{formatFileSize(entry.removedFilesBytes)}</td><td>{entry.net >= 0 ? '+' : '−'}{formatCount(Math.abs(entry.net))}</td><td>{entry.activeProducts ?? '—'}</td></tr>{/each}</tbody></table></div>
          <p class="muted metrics-note">“Added” is the month a product was first seen by a scan; “Removed” is the month of the first scan after it was last seen missing. Active counts come from the last successful scan of each month.</p>
        </section>

        <section class="metrics-panel" aria-label="Library size over time">
          <div class="metrics-panel-head"><div><h2>Library size over time</h2><p class="muted">Recorded automatically on each successful scan.</p></div></div>
          {#if metricsSnapshotMonths.length > 1}
            <div class="metrics-growth-chart" role="img" aria-label="Recorded library size by month">{#each metricsSnapshotMonths as entry (entry.month)}<div class="metrics-growth-col"><div class="metrics-growth-pair single"><span class="metrics-growth-bar snapshot" style:height={`${(entry.filesBytes / metricsSnapshotMax) * 100}%`} title={`${monthLabel(entry.month)}: ${formatFileSize(entry.filesBytes)}`}></span></div><small>{monthLabel(entry.month)}</small></div>{/each}</div>
            <p class="metrics-value-line">Latest recorded snapshot: <strong>{formatFileSize(metricsSnapshotMonths[metricsSnapshotMonths.length - 1].filesBytes)}</strong> on disk · {formatCount(metricsSnapshotMonths[metricsSnapshotMonths.length - 1].productsFound)} products</p>
          {:else}
            <p class="muted">One size snapshot is recorded per successful scan (the first was taken just now, when this page was opened). This trend will build up over the coming scans — the growth counts above already use the full scan history.</p>
          {/if}
        </section>

        <div class="metrics-two-col">
          <section class="metrics-panel" aria-label="Largest products">
            <div class="metrics-panel-head"><div><h2>Largest products</h2><p class="muted">By catalogued files on disk. Select one to open it.</p></div></div>
            {#if metrics.largestProducts.length}<ol class="metrics-list">{#each metrics.largestProducts as product (product.id)}<li><button type="button" class="metrics-list-btn" onclick={() => openMetricsProduct(product)}><span><strong>{product.name}</strong><small>{product.category} · {product.maker}</small></span><span class="metrics-list-size">{formatFileSize(product.filesBytes)}<small>{formatCount(product.fileCount)} files</small></span></button></li>{/each}</ol>{:else}<p class="muted">No products catalogued yet.</p>{/if}
          </section>
          <section class="metrics-panel" aria-label="By developer">
            <div class="metrics-panel-head"><div><h2>By developer</h2><p class="muted">Top 10 of {formatCount(metrics.developerCount)} by catalogued size.</p></div></div>
            {#if metrics.developers.length}<ol class="metrics-list">{#each metrics.developers as developer (developer.name)}<li class="metrics-dev-row"><span class="metrics-dev-name"><strong>{developer.name}</strong><small>{formatCount(developer.products)} products</small></span><span class="metrics-bar-track small"><span class="metrics-bar-fill" style:width={`${metrics.developers[0].filesBytes ? (developer.filesBytes / metrics.developers[0].filesBytes) * 100 : 0}%`}></span></span><span class="metrics-list-size">{formatFileSize(developer.filesBytes)}</span></li>{/each}</ol>{:else}<p class="muted">No products catalogued yet.</p>{/if}
          </section>
        </div>
        {#if catalog.demoMode}<p class="muted metrics-note">Demo catalogue: growth history and scan snapshots are not available for the sample products.</p>{/if}
      {/if}
    {:else if vendorMode}
      <section class="page-heading"><div><div class="eyebrow">BROWSE YOUR COLLECTION</div><h1>By developer</h1><p class="subheading">Explore products grouped by the people who make them.</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{vendors.length}</span><span>developers<br/>in your library</span></div></div></section>
      <div class="toolbar toolbar-search"><div class="search"><span class="search-icon" aria-hidden="true">⌕</span><input bind:this={searchInput} bind:value={query} oninput={syncSearchFromInput} onchange={syncSearchFromInput} oncompositionend={syncSearchFromInput} aria-label="Search developers, products, or tags" placeholder="Search developers, products, tags..."/><kbd>⌘ K</kbd>{#if query}<button type="button" class="search-clear" aria-label="Clear search" title="Clear search" onclick={clearSearch}>×</button>{/if}</div></div><div class="toolbar toolbar-controls"><div class="toolbar-right">{#if canUsePersonalTracking}<div class="view-switch rating-switch" role="group" aria-label="Star rating shown on cards"><button class:chosen={ratingView === 'community'} aria-label="Show the community average rating" title="Community average rating" onclick={() => setRatingView('community')}>Community</button><button class:chosen={ratingView === 'mine'} aria-label="Show my own rating" title="My rating" onclick={() => setRatingView('mine')}>Mine</button></div>{/if}<button class="filter-btn" onclick={() => {vendorMode=false; selectedVendor=''; selectedReleaseGroup='';}}>▦ <span>All products</span></button></div></div>
      {#if querySuggestTags.length}<div class="tag-filter-row tag-suggest-row" aria-label="Tags matching your search"><span class="tag-filter-label">Matching tags</span>{#each querySuggestTags as facet (facet.name)}<button type="button" class="tag-chip" onclick={() => toggleTagFilter(facet.name)}>{facet.name} <small>{facet.count}</small></button>{/each}</div>{/if}{#if tagFilters.length}<div class="tag-filter-row tag-active-row" aria-label="Active tag filters"><span class="tag-filter-label">Filtered by</span>{#each tagFilters as name (name)}<button type="button" class="tag-chip active" title={`Remove the ${name} filter`} onclick={() => toggleTagFilter(name)}>{name} ×</button>{/each}<button type="button" class="tag-chip tag-chip-clear" onclick={clearTagFilters}>Clear all</button></div>{/if}<div class="vendor-sections">{#each vendorProducts as vendor}<section class="vendor-section"><div class="vendor-heading"><div><h2><button onclick={() => filterVendor(vendor.name)}>{vendor.name} <span>↗</span></button></h2><p>{vendor.products.length} {vendor.products.length === 1 ? 'product' : 'products'}</p>{#if vendor.website}<a class="vendor-website-link" href={vendor.website} target="_blank" rel="noopener noreferrer">Vendor website ↗</a>{/if}</div><button class="vendor-view-all" onclick={() => filterVendor(vendor.name)}>View all products →</button></div><div class="product-grid">{#each vendor.products as product (product.id)}<button class="product-card" onclick={() => selected = product}><div class="product-art {product.color}" style:background-image={product.image ? `linear-gradient(#10111320,#10111320),url(${product.image})` : ''}><div class="art-grain"></div>{#if !product.image}<span class="card-glyph">{product.art}</span>{/if}<span class="art-label">{product.maker}</span>{#if canUsePersonalTracking && product.personalStatus === 'interested'}<span class="personal-pin" role="img" aria-label="Pinned">📌</span>{:else if canUsePersonalTracking && product.personalStatus === 'installed'}<span class="installed-ribbon" role="img" aria-label="Installed">Installed</span>{/if}</div><div class="card-content"><div class="card-category">{product.category} <span>·</span> {product.kind}</div><div class="card-name">{product.name}</div><span class="card-maker vendor-link" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><div class="card-tags">{#each (product.tags || []).slice(0, 3) as tag (tag.name)}<span class="tag-badge" class:active={tagFilters.includes(tag.name)} role="button" tabindex="0" title={tagFilters.includes(tag.name) ? `Remove the ${tag.name} filter` : `Filter by ${tag.name}`} onclick={(event) => { event.stopPropagation(); toggleTagFilter(tag.name); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggleTagFilter(tag.name); } }}>{tag.name}</span>{/each}</div><div class="card-footer"><span>{product.size}</span><span class="card-footer-end"><span class="card-stars" role="img" aria-label={ratingTitleFor(product, ratingView)} title={ratingTitleFor(product, ratingView)}>{#each [1, 2, 3, 4, 5] as star}<span class="card-star" class:lit={star <= ratingStarsFor(product, ratingView)}>★</span>{/each}</span><span class="card-arrow">↗</span></span></div></div></button>{/each}</div></section>{/each}</div>
    {:else}
      <section class="page-heading"><div><div class="eyebrow">YOUR SOUND, IN ONE PLACE</div><h1>{selectedReleaseGroup || selectedVendor || (recentMode ? 'Recently added' : active === 'All library' ? 'Your library' : activeGroupPath.at(-1) || active)}</h1><p class="subheading">{selectedReleaseGroup ? `Products from release group ${selectedReleaseGroup}.` : selectedVendor ? `Products by ${selectedVendor}.` : recentMode ? recentlyAddedNote(recentSummary) : active === 'All library' ? 'Everything you need to make something great.' : `Browse ${[active, ...activeGroupPath].join(' / ')} and drill into its folders.`}</p></div><div class="heading-right"><div class="collection-stat"><span class="stat-number">{products.length}</span><span>products<br/>in your library</span></div></div></section>
      {#if active !== 'All library' && activeGroupPath.length}<div class="folder-head-row"><nav class="folder-breadcrumbs" aria-label="Library folder path"><button onclick={() => setLibraryFolderDepth(0)}>{active}</button>{#each activeGroupPath as segment, index}<span>/</span><button onclick={() => setLibraryFolderDepth(index + 1)}>{segment}</button>{/each}</nav>{#if role === 'admin'}<button type="button" class="folder-image-btn" title="Set the branded image shown on this folder's card" onclick={openFolderImageModal}>✎ Folder image</button>{/if}</div>{/if}
      <div class="toolbar toolbar-search"><div class="search" data-tour="search"><span class="search-icon" aria-hidden="true">⌕</span><input bind:this={searchInput} bind:value={query} oninput={syncSearchFromInput} onchange={syncSearchFromInput} oncompositionend={syncSearchFromInput} aria-label="Search products, developers, categories, or tags" placeholder="Search products, developers, categories, tags..."/><kbd>⌘ K</kbd>{#if query}<button type="button" class="search-clear" aria-label="Clear search" title="Clear search" onclick={clearSearch}>×</button>{/if}</div></div><div class="toolbar toolbar-controls"><div class="toolbar-right">{#if canUsePersonalTracking}<div class="view-switch rating-switch" role="group" aria-label="Star rating shown on cards"><button class:chosen={ratingView === 'community'} aria-label="Show the community average rating" title="Community average rating" onclick={() => setRatingView('community')}>Community</button><button class:chosen={ratingView === 'mine'} aria-label="Show my own rating" title="My rating" onclick={() => setRatingView('mine')}>Mine</button></div>{/if}<span class="view-separator"></span><div class="view-switch" data-tour="view-switch"><button class:chosen={view==='grid'} aria-label="Grid view" onclick={() => { view = 'grid'; clearSelection(); }}>▦</button><button class:chosen={view==='list'} aria-label="List view" onclick={() => view='list'}>☰</button></div></div></div>
      {#if querySuggestTags.length}<div class="tag-filter-row tag-suggest-row" aria-label="Tags matching your search"><span class="tag-filter-label">Matching tags</span>{#each querySuggestTags as facet (facet.name)}<button type="button" class="tag-chip" onclick={() => toggleTagFilter(facet.name)}>{facet.name} <small>{facet.count}</small></button>{/each}</div>{/if}{#if selectedVendor || selectedReleaseGroup || tagFilters.length}<div class="tag-filter-row tag-active-row" aria-label="Active filters"><span class="tag-filter-label">Filtered by</span>{#if selectedVendor}<button type="button" class="tag-chip active" title={`Remove the ${selectedVendor} developer filter`} onclick={() => (selectedVendor = '')}>Developer: {selectedVendor} ×</button>{/if}{#if selectedReleaseGroup}<button type="button" class="tag-chip active" title={`Remove the ${selectedReleaseGroup} release group filter`} onclick={() => (selectedReleaseGroup = '')}>Release group: {selectedReleaseGroup} ×</button>{/if}{#each tagFilters as name (name)}<button type="button" class="tag-chip active" title={`Remove the ${name} filter`} onclick={() => toggleTagFilter(name)}>{name} ×</button>{/each}<button type="button" class="tag-chip tag-chip-clear" onclick={clearLibraryFilters}>Clear all</button></div>{/if}<div class="results-line"><span><strong>{shown.length} products</strong>{active !== 'All library' ? ` in ${active}` : ''}</span>{#if selectionMode && !selectedIds.length}<span class="list-select-hint">Tick products to bulk-edit tags</span>{/if}<button class="sort-btn">Recently added <span>⌄</span></button></div>
      {#if view === 'grid'}<div class="product-grid" aria-label="Folders and products">{#each visibleFolders as folder (folder.path)}<button class="product-card folder-product-card" onclick={() => openLibraryFolder(folder.name)}><div class="product-art folder-art">{#if folder.cover}<img class="folder-cover" src={folder.cover} alt=""/>{:else if folder.images.length === 1}<img class="folder-cover" src={folder.images[0]} alt=""/>{:else if folder.images.length > 1}<div class="folder-mosaic" style:grid-template-rows={folder.images.length > 2 ? '1fr 1fr' : '1fr'}>{#each folder.images as image}<img src={image} alt=""/>{/each}</div>{:else}<div class="art-grain"></div><span class="card-glyph">▰</span>{/if}<div class="art-scrim"></div><span class="art-label">Folder</span></div><div class="card-content"><div class="card-category">{[active, ...activeGroupPath].join(' / ')} <span>·</span> Folder</div><div class="card-name">{folder.name}</div><span class="card-maker">{folder.count} {folder.count === 1 ? 'product' : 'products'}</span><div class="card-footer"><span>Open folder</span><span class="card-arrow">↗</span></div></div></button>{/each}{#each shown as product (product.id)}<button class="product-card" onclick={() => selected = product}><div class="product-art {product.color}" style:background-image={product.image ? `linear-gradient(#10111320,#10111320),url(${product.image})` : ''}><div class="art-grain"></div>{#if !product.image}<span class="card-glyph">{product.art}</span>{/if}<span class="art-label">{product.maker}</span>{#if canUsePersonalTracking && product.personalStatus === 'interested'}<span class="personal-pin" role="img" aria-label="Pinned">📌</span>{:else if canUsePersonalTracking && product.personalStatus === 'installed'}<span class="installed-ribbon" role="img" aria-label="Installed">Installed</span>{/if}</div><div class="card-content"><div class="card-category">{product.category} <span>·</span> {product.kind}</div><div class="card-name">{product.name}</div><span class="card-maker vendor-link" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><div class="card-tags">{#each (product.tags || []).slice(0, 3) as tag (tag.name)}<span class="tag-badge" class:active={tagFilters.includes(tag.name)} role="button" tabindex="0" title={tagFilters.includes(tag.name) ? `Remove the ${tag.name} filter` : `Filter by ${tag.name}`} onclick={(event) => { event.stopPropagation(); toggleTagFilter(tag.name); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggleTagFilter(tag.name); } }}>{tag.name}</span>{/each}</div><div class="card-footer"><span>{product.size}</span><span class="card-footer-end"><span class="card-stars" role="img" aria-label={ratingTitleFor(product, ratingView)} title={ratingTitleFor(product, ratingView)}>{#each [1, 2, 3, 4, 5] as star}<span class="card-star" class:lit={star <= ratingStarsFor(product, ratingView)}>★</span>{/each}</span><span class="card-arrow">↗</span></span></div></div></button>{/each}</div>
      {:else}<div class="list-wrap">
        <div class="list-head">
          <span class="list-head-product">
            {#if selectionMode}<input type="checkbox" class="row-select" aria-label="Select all products in this view" title="Select all products in this view" checked={allVisibleSelected} onchange={toggleSelectAllVisible}/>{/if}
            <button type="button" class="sort-header" class:sort-active={listSortKey === 'product'} aria-label={listSortLabel('product', 'Product name')} title={listSortLabel('product', 'Product name')} onclick={() => toggleListSort('product')}>PRODUCT <span class="sort-indicator" aria-hidden="true">{listSortIndicator('product')}</span></button>
          </span>
          <span><button type="button" class="sort-header" class:sort-active={listSortKey === 'category'} aria-label={listSortLabel('category', 'Category')} title={listSortLabel('category', 'Category')} onclick={() => toggleListSort('category')}>CATEGORY <span class="sort-indicator" aria-hidden="true">{listSortIndicator('category')}</span></button></span>
          <span><button type="button" class="sort-header" class:sort-active={listSortKey === 'developer'} aria-label={listSortLabel('developer', 'Developer')} title={listSortLabel('developer', 'Developer')} onclick={() => toggleListSort('developer')}>DEVELOPER <span class="sort-indicator" aria-hidden="true">{listSortIndicator('developer')}</span></button></span>
          <span><button type="button" class="sort-header" class:sort-active={listSortKey === 'size'} aria-label={listSortLabel('size', 'Archive size')} title={listSortLabel('size', 'Archive size')} onclick={() => toggleListSort('size')}>ARCHIVE SIZE <span class="sort-indicator" aria-hidden="true">{listSortIndicator('size')}</span></button></span>
        </div>{#each visibleFolders as folder (folder.path)}<button class="list-row folder-list-row" onclick={() => openLibraryFolder(folder.name)}><span class="list-product"><i class="list-art folder-list-art">{#if folder.cover}<img class="list-folder-cover" src={folder.cover} alt=""/>{:else}▰{/if}</i><span><strong>{folder.name}</strong><small>Folder · {folder.count} {folder.count === 1 ? 'product' : 'products'}</small></span></span><span>{[active, ...activeGroupPath].join(' / ')}</span><span>—</span><span>—</span></button>{/each}{#each sortedShown as product (product.id)}<div class="list-row" role="button" tabindex="0" onclick={() => selected = product} onkeydown={(event) => { if (event.target.closest('input')) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selected = product; } }}><span class="list-product">{#if selectionMode}<input type="checkbox" class="row-select" aria-label={`Select ${product.name}`} checked={selectedIds.includes(product.id)} onclick={(event) => event.stopPropagation()} onchange={() => toggleSelection(product.id)}/>{/if}<i class="list-art {product.color}">{product.art}</i><span><strong>{product.name}</strong><small>{product.kind}{#if product.tags?.length} · {product.tags.map((tag) => tag.name).join(', ')}{/if}</small></span></span><span>{product.category}</span><span class="table-vendor" role="button" tabindex="0" onclick={(event) => { event.stopPropagation(); filterVendor(product.maker); }} onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); filterVendor(product.maker); } }}>{product.maker}</span><span>{product.size}</span></div>{/each}</div>
      {#if selectionMode && selectedIds.length}<div class="bulk-bar" role="region" aria-label="Bulk tag editing"><div class="bulk-summary"><strong>{selectedIds.length}</strong><span>{selectedIds.length === 1 ? 'product' : 'products'} selected</span><div class="bulk-mode"><button type="button" class:active={bulkMode === 'add'} onclick={() => { bulkMode = 'add'; bulkError = ''; bulkMessage = ''; }}>Add tags</button><button type="button" class:active={bulkMode === 'remove'} onclick={() => { bulkMode = 'remove'; bulkError = ''; bulkMessage = ''; }}>Remove tags</button></div></div><div class="bulk-tag-area">{#each bulkTags as name (name)}<span class="tag-chip editable">{name}<button type="button" aria-label={`Do not change ${name}`} onclick={() => removeBulkTag(name)}>×</button></span>{/each}<input class="bulk-input" bind:value={bulkQuery} list="bulk-tag-options" placeholder="Search tags to {bulkMode === 'add' ? 'add' : 'remove'}…" oninput={() => bulkError = ''} onkeydown={handleBulkKeydown}/>{#if bulkQueryClean && !bulkQueryMatch && !bulkTags.some((tag) => tag.toLowerCase() === bulkQueryClean.toLowerCase())}<button type="button" class="tag-chip create" title={`Create the tag ${bulkQueryClean}`} onclick={() => addBulkTag(bulkQueryClean)}>+ Create “{bulkQueryClean}”</button>{/if}{#if bulkSuggestions.length}<span class="bulk-suggest">{#each bulkSuggestions as suggestion (suggestion.name)}<button type="button" class="tag-chip" title={`Add ${suggestion.name}`} onclick={() => addBulkTag(suggestion.name)}>{suggestion.name}</button>{/each}</span>{/if}<datalist id="bulk-tag-options">{#each knownTags as tag (tag.name)}<option value={tag.name}></option>{/each}</datalist></div><div class="bulk-actions">{#if bulkMessage}<span class="bulk-message" role="status">{bulkMessage}</span>{/if}{#if bulkError}<span class="bulk-error" role="alert">{bulkError}</span>{/if}<span class="bulk-hint">{#if bulkTags.length}{bulkMode === 'add' ? 'Add these tags' : 'Remove these tags'}{:else if bulkQueryMatch}Press Enter or click the match to add “{bulkQueryMatch.name}”{:else if bulkQueryClean}Press Enter or click + Create to add “{bulkQueryClean}” as a new tag{:else}Type to search existing tags{/if}</span><button type="button" class="cancel-btn" onclick={clearSelection}>Cancel</button><button type="button" class="save-btn" disabled={bulkBusy || (!bulkTags.length && !bulkQueryMatch)} onclick={applyBulkTags}>{bulkBusy ? 'Applying…' : `${bulkMode === 'add' ? 'Add' : 'Remove'} tags`}</button></div></div>{/if}{/if}
      {#if shown.length === 0 && visibleFolders.length === 0}<div class="empty-state"><div>⌕</div><h3>No products found</h3><p>Try a different search or category.</p></div>{/if}
      <footer class="page-footer"><span>Showing {totalInView} of {products.length} products</span><span>{scanStatus.configured ? 'Files indexed from mounted library' : catalog.demoMode ? 'Illustrative sample inventory' : 'No mounted library configured'} <i class="sync-dot"></i></span></footer>
    {/if}
    {#if folderImageModal}
      <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && closeFolderImageModal()}><form class="edit-modal" onsubmit={saveFolderImage}><div class="modal-heading"><div><div class="eyebrow">ADMIN · FOLDER</div><h2>Folder image</h2></div><button type="button" class="close-modal" onclick={closeFolderImageModal}>×</button></div><p class="muted folder-image-path">{folderImageModal.path}</p>{#if folderImagePreview || folderImageModal.cover}<div class="image-preview"><img src={folderImagePreview || folderImageModal.cover} alt="Folder preview"/></div>{/if}<label class="form-field full">Branded image <span class="field-hint">JPG only · shown on the folder card</span><input type="file" accept="image/jpeg,.jpg,.jpeg" onchange={chooseFolderImage}/></label>{#if folderImageMessage}<p class="review-message" role="status">{folderImageMessage}</p>{/if}<div class="modal-footer"><span>{folderImageModal.cover ? 'A branded image is set for this folder.' : 'No branded image — the card shows a collage of product images.'}</span>{#if folderImageModal.cover}<button type="button" class="cancel-btn danger-btn" disabled={folderImageBusy} onclick={removeFolderImage}>Remove image</button>{/if}<button type="button" class="cancel-btn" onclick={closeFolderImageModal}>Cancel</button><button type="submit" class="save-btn" disabled={folderImageBusy || !folderImageFile}>{folderImageBusy ? 'Saving…' : 'Save changes'}</button></div></form></div>
    {/if}
    <TicketModal
      open={ticketModalOpen}
      product={ticketModalProduct}
      ticket={ticketModalTicket}
      demoMode={Boolean(catalog.demoMode && !isAuthenticatedTicketUser)}
      onClose={closeTicketModal}
      onSubmit={saveTicketFromModal}
      onRemoveAttachment={removeTicketAttachmentFromModal}
      onOpenLightbox={(image) => (lightboxImage = image)}
    />
    {#if lightboxImage}
      <div class="modal-backdrop lightbox-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (lightboxImage = null)}>
        <div class="lightbox-dialog" role="dialog" aria-modal="true" aria-label={lightboxImage.name || 'Screenshot preview'}>
          <div class="lightbox-head">
            <span>{lightboxImage.name || 'Screenshot'}</span>
            <div class="lightbox-actions">
              <a href={lightboxImage.url} target="_blank" rel="noopener noreferrer">Open original ↗</a>
              <button type="button" class="close-modal" aria-label="Close preview" onclick={() => (lightboxImage = null)}>×</button>
            </div>
          </div>
          <img src={lightboxImage.url} alt={lightboxImage.name || 'Screenshot preview'} />
        </div>
      </div>
    {/if}
  </main>
  <GuidedTour
    open={tourOpen}
    steps={tourSteps}
    index={tourIndex}
    onNext={nextTourStep}
    onPrev={prevTourStep}
    onClose={closeTour}
  />
</div>
