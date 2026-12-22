export const TOUR_STORAGE_KEY = 'soundvault-tour-completed-v1';

export function hasCompletedTour(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourCompleted(storage = globalThis.localStorage) {
  try {
    storage?.setItem(TOUR_STORAGE_KEY, '1');
  } catch {
    // Ignore storage failures (for example restricted private browsing modes).
  }
}

export function buildTourSteps({
  canUsePersonalTracking = false,
  hasDownloads = false,
  hasSampleProduct = false,
  hasProductFiles = false
} = {}) {
  const steps = [
    {
      id: 'welcome',
      title: 'Welcome to Soundvault',
      body: 'Here is a quick tour of how to browse, search, filter, and download from the audio library. You can replay this anytime from the ? button in the top bar.',
      target: null,
      view: 'library'
    },
    {
      id: 'library-nav',
      title: 'Browse categories & folders',
      body: 'Pick a category in the sidebar, open All library to drill into folders, or choose By developer to explore everything grouped by maker.',
      target: '[data-tour="library-nav"]',
      view: 'library',
      openSidebar: true
    },
    {
      id: 'search',
      title: 'Search everything at once',
      body: 'Type a product, developer, category, or tag — or press Ctrl+K (⌘K on Mac) from anywhere. Matching tags appear just below the bar so you can click to filter.',
      target: '[data-tour="search"]',
      view: 'library'
    },
    {
      id: 'tags',
      title: 'Combine multiple tags',
      body: 'Open Tags in the sidebar (or click any tag badge on a card) to stack filters together and narrow the list to products that match every selected tag.',
      target: '[data-tour="tags-nav"]',
      view: 'library',
      openSidebar: true
    },
    {
      id: 'views',
      title: 'Switch between grid and list',
      body: 'Browse visually with image cards, or switch to list view to scan archive sizes quickly and sort by Product, Category, Developer, or Archive size.',
      target: '[data-tour="view-switch"]',
      view: 'library'
    }
  ];

  if (canUsePersonalTracking) {
    steps.push({
      id: 'personal',
      title: 'Pin or mark Installed',
      body: 'On any product page you can pin items for later or mark what you have installed. These lists are private to your account and update here in the sidebar.',
      target: '[data-tour="personal-nav"]',
      view: 'library',
      openSidebar: true
    });
  }

  if (hasSampleProduct) {
    if (hasProductFiles) {
      steps.push({
        id: 'detail-files',
        title: hasDownloads ? 'Direct archive downloads' : 'Files in each product',
        body: hasDownloads
          ? 'Click Download next to any .rar or .zip file to save it straight to your browser. Make sure Tailscale is connected on your device first — downloads run privately over Tailscale. For multi-part packs, download every part into the same folder before extracting.'
          : 'This list shows every archive file and size inside the product folder, including multi-part sets such as .part01.rar or .r00 volumes.',
        target: '[data-tour="detail-files"]',
        view: 'detail'
      });
    }

    steps.push({
      id: 'detail-install',
      title: 'Product details & install guides',
      body: 'Check the developer, version date, archive size, and whether an install has been tested (✓ Approved). Click the developer or release group to see matching products. Installation notes and any attached PDF, TXT or JPG guides are listed here.',
      target: '[data-tour="detail-install"]',
      view: 'detail'
    });
  }

  steps.push({
    id: 'help',
    title: 'Replay this tour anytime',
    body: 'Click the ? button whenever you want a quick refresher. You are all set — enjoy exploring the library.',
    target: '[data-tour="help-btn"]',
    view: 'library'
  });

  return steps;
}
