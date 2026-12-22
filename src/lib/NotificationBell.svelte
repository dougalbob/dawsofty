<script>
  import { onMount } from 'svelte';
  import { notificationKindLabel } from './tickets.js';

  export let notifications = [];
  export let unreadCount = 0;
  export let open = false;
  export let onToggle = () => {};
  export let onClose = () => {};
  export let onSelect = () => {};
  export let onMarkAllRead = () => {};

  onMount(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape' && open) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  function formatTimestamp(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  $: badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
</script>

<div class="notification-picker" data-tour="notifications">
  <button
    type="button"
    class="icon-btn bell-btn"
    class:has-unread={unreadCount > 0}
    aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
    title={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
    aria-haspopup="dialog"
    aria-expanded={open}
    onclick={onToggle}
  >
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
    </svg>
    {#if unreadCount > 0}
      <span class="bell-badge" aria-hidden="true">{badgeText}</span>
    {/if}
  </button>

  {#if open}
    <button type="button" class="theme-menu-backdrop" aria-label="Close notifications" onclick={onClose}></button>
    <div class="notification-menu" role="dialog" aria-label="Notifications">
      <div class="notification-menu-head">
        <strong>Notifications</strong>
        {#if unreadCount > 0}
          <button type="button" class="notification-mark-all" onclick={onMarkAllRead}>Mark all read</button>
        {/if}
      </div>

      {#if notifications.length}
        <div class="notification-list">
          {#each notifications as item (item.id)}
            <button
              type="button"
              class="notification-item"
              class:unread={!item.readAt}
              onclick={() => onSelect(item)}
            >
              <div class="notification-item-meta">
                <span class={`notification-kind kind-${item.kind}`}>{notificationKindLabel(item.kind)}</span>
                <time datetime={item.createdAt}>{formatTimestamp(item.createdAt)}</time>
                {#if !item.readAt}
                  <span class="notification-dot" aria-label="Unread"></span>
                {/if}
              </div>
              <strong>{item.title}</strong>
              {#if item.body}
                <p>{item.body}</p>
              {/if}
            </button>
          {/each}
        </div>
      {:else}
        <div class="notification-empty">
          <strong>You're all caught up</strong>
          <p>Ticket updates, wish list news, and future announcements will appear here.</p>
        </div>
      {/if}
    </div>
  {/if}
</div>
