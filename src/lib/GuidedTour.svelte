<script>
  import { onDestroy, tick } from 'svelte';

  export let open = false;
  export let steps = [];
  export let index = 0;
  export let onNext = () => {};
  export let onPrev = () => {};
  export let onClose = () => {};

  let tooltipEl;
  let primaryBtn;
  let highlightRect = null;
  let tooltipStyle = '';
  let placed = false;
  let measureToken = 0;
  let resizeObserver;
  let rafId = 0;
  let settleTimer = 0;

  $: step = steps[index] || null;
  $: isFirst = index <= 0;
  $: isLast = index >= steps.length - 1;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function clearPlacement() {
    highlightRect = null;
    placed = false;
    tooltipStyle = '';
  }

  function computeLayout() {
    if (!open || !step || typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 16;
    const gap = 14;
    const pad = 6;

    const targetEl = step.target ? document.querySelector(step.target) : null;
    const rect = targetEl ? targetEl.getBoundingClientRect() : null;
    const visible = Boolean(
      rect &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.top < vh &&
      rect.right > 0 &&
      rect.left < vw
    );

    if (visible) {
      const left = clamp(rect.left - pad, 4, vw - 4);
      const top = clamp(rect.top - pad, 4, vh - 4);
      const right = clamp(rect.right + pad, 4, vw - 4);
      const bottom = clamp(rect.bottom + pad, 4, vh - 4);
      highlightRect = {
        top,
        left,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
      };
    } else {
      highlightRect = null;
    }

    const cardWidth = Math.min(360, vw - margin * 2);
    const cardHeight = tooltipEl?.offsetHeight || 220;

    if (!highlightRect) {
      tooltipStyle = `width:${cardWidth}px;left:${Math.round((vw - cardWidth) / 2)}px;top:${Math.round(clamp((vh - cardHeight) / 2, margin, Math.max(margin, vh - cardHeight - margin)))}px;`;
      placed = true;
      return;
    }

    const spaceBelow = vh - (highlightRect.top + highlightRect.height) - margin;
    const spaceAbove = highlightRect.top - margin;
    const spaceRight = vw - (highlightRect.left + highlightRect.width) - margin;
    const spaceLeft = highlightRect.left - margin;

    let top;
    let left;

    if (spaceBelow >= cardHeight + gap) {
      top = highlightRect.top + highlightRect.height + gap;
      left = clamp(highlightRect.left, margin, vw - cardWidth - margin);
    } else if (spaceAbove >= cardHeight + gap) {
      top = highlightRect.top - cardHeight - gap;
      left = clamp(highlightRect.left, margin, vw - cardWidth - margin);
    } else if (spaceRight >= cardWidth + gap) {
      left = highlightRect.left + highlightRect.width + gap;
      top = clamp(highlightRect.top, margin, vh - cardHeight - margin);
    } else if (spaceLeft >= cardWidth + gap) {
      left = highlightRect.left - cardWidth - gap;
      top = clamp(highlightRect.top, margin, vh - cardHeight - margin);
    } else {
      left = Math.round((vw - cardWidth) / 2);
      top = Math.round(clamp(vh - cardHeight - margin, margin, vh - cardHeight - margin));
    }

    tooltipStyle = `width:${cardWidth}px;left:${Math.round(left)}px;top:${Math.round(clamp(top, margin, Math.max(margin, vh - cardHeight - margin)))}px;`;
    placed = true;
  }

  async function syncStep() {
    const token = ++measureToken;
    if (!open || !step || typeof window === 'undefined') {
      clearPlacement();
      return;
    }

    await tick();
    // Wait briefly so parent view changes and sidebar drawer transitions finish before measuring.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (token !== measureToken || !open) return;

    const targetEl = step.target ? document.querySelector(step.target) : null;
    if (targetEl) {
      targetEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (token !== measureToken || !open) return;
    }

    computeLayout();
    await tick();
    if (token !== measureToken || !open) return;
    computeLayout();
    primaryBtn?.focus({ preventScroll: true });

    // Re-measure once sidebar width/drawer transitions settle (~220ms).
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      if (token === measureToken && open) computeLayout();
    }, 240);
  }

  function scheduleMeasure() {
    if (!open || typeof window === 'undefined') return;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(computeLayout);
  }

  function handleKeydown(event) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (isLast) onClose();
      else onNext();
    } else if (event.key === 'ArrowLeft' && !isFirst) {
      event.preventDefault();
      onPrev();
    }
  }

  $: if (open && step) {
    void syncStep();
  } else {
    clearPlacement();
  }

  $: if (typeof window !== 'undefined') {
    if (open) {
      window.addEventListener('resize', scheduleMeasure);
      window.addEventListener('scroll', scheduleMeasure, true);
      window.addEventListener('keydown', handleKeydown);
      if (tooltipEl && typeof ResizeObserver !== 'undefined') {
        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(scheduleMeasure);
        resizeObserver.observe(tooltipEl);
      }
    } else {
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('keydown', handleKeydown);
      resizeObserver?.disconnect();
    }
  }

  onDestroy(() => {
    if (typeof window !== 'undefined') {
      cancelAnimationFrame(rafId);
      clearTimeout(settleTimer);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('keydown', handleKeydown);
    }
    resizeObserver?.disconnect();
  });
</script>

{#if open && step}
  <div class="tour-layer" role="presentation">
    {#if highlightRect}
      <div
        class="tour-spotlight"
        aria-hidden="true"
        style={`top:${highlightRect.top}px;left:${highlightRect.left}px;width:${highlightRect.width}px;height:${highlightRect.height}px;`}
      ></div>
    {:else}
      <div class="tour-dim" aria-hidden="true"></div>
    {/if}

    <div
      bind:this={tooltipEl}
      class="tour-card"
      class:tour-card-ready={placed}
      style={tooltipStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="soundvault-tour-title"
      aria-describedby="soundvault-tour-body"
    >
      <div class="tour-card-head">
        <span class="tour-step-badge">Step {index + 1} of {steps.length}</span>
        <button type="button" class="tour-close" aria-label="Skip tour" onclick={onClose}>×</button>
      </div>
      <h2 id="soundvault-tour-title">{step.title}</h2>
      <p id="soundvault-tour-body">{step.body}</p>
      <div class="tour-progress" aria-hidden="true">
        {#each steps as item, dotIndex (item.id)}
          <span class:active={dotIndex === index} class:done={dotIndex < index}></span>
        {/each}
      </div>
      <div class="tour-actions">
        <button type="button" class="tour-skip" onclick={onClose}>Skip tour</button>
        <div class="tour-nav-buttons">
          {#if !isFirst}
            <button type="button" class="cancel-btn" onclick={onPrev}>Back</button>
          {/if}
          <button
            bind:this={primaryBtn}
            type="button"
            class="save-btn"
            onclick={() => (isLast ? onClose() : onNext())}
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
