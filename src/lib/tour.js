// Bumped to v2 when the tour was refreshed for themes, the wish list,
// support tickets/notifications, and the admin tools added since the
// original tour — so everyone who completed the old tour sees the new
// one once. Replay via the ? button always works regardless.
export const TOUR_STORAGE_KEY = 'soundvault-tour-completed-v2';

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
  canUseWishes = false,
  canUseTickets = false,
  isAdmin = false,
  hasDownloads = false,
  hasSampleProduct = false,
  hasProductFiles = false
} = {}) {
  const steps = [
    {
      id: 'welcome',
      title: 'Welcome to Soundvault',
      body: 'Here’s how to browse, search and filter the library, pin or mark products, ask for what’s missing, get install help, and — if you’re an admin — keep the catalogue tidy. You can replay this anytime from the ? button in the top bar.',
      target: null,
      view: 'library'
    },
    {
      id: 'library-nav',
      title: 'Browse categories & folders',
      body: 'Pick a category in the sidebar, open All library to drill into folders, or choose By developer to explore everything grouped by maker. Folders appear as cards first in the grid — with a branded cover if one is set, or a collage of product images — and clicking one drills into it.',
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
      body:
        'Browse visually with image cards, or switch to list view to scan archive sizes quickly and sort by Product, Category, Developer, or Archive size.' +
        (isAdmin
          ? ' Admins: in list view, tick products (or the header box to select everything visible) and use the bar at the bottom to add or remove tags across all of them — new tag names are created inline.'
          : ''),
      target: '[data-tour="view-switch"]',
      view: 'library'
    }
  ];

  if (canUsePersonalTracking) {
    steps.push({
      id: 'personal',
      title: 'Pin or mark installed',
      body: 'On any product page you can 📌 Pin something for later or ✓ Mark installed to record what you’ve set up — one at a time, private to your account. Your Pinned and Installed lists and counts live here in the sidebar.',
      target: '[data-tour="personal-nav"]',
      view: 'library',
      openSidebar: true
    });
  }

  if (canUseWishes) {
    steps.push({
      id: 'wishlist',
      title: 'Wish list: ask for what’s missing',
      body: 'The Wish list is one shared list of products the library doesn’t have yet. Add a name, product URL and developer (you’ll be warned about likely duplicates) or click “I want this too” on someone else’s wish. Admins mark wishes Available — optionally linking the library product — or Declined with a reason, and everyone who asked is notified.',
      target: '[data-tour="wish-nav"]',
      view: 'library',
      openSidebar: true
    });
  }

  steps.push({
    id: 'themes',
    title: 'Make it yours: five themes',
    body: 'The ◐ button in the top bar switches between five looks — Studio (the default), Synthwave, Tape Deck, Velvet, and Daylight (light). Your choice is remembered in this browser.',
    target: '[data-tour="theme-picker"]',
    view: 'library'
  });

  if (hasSampleProduct) {
    if (hasProductFiles) {
      steps.push({
        id: 'detail-files',
        title: hasDownloads ? 'Direct archive downloads' : 'Files in each product',
        body: hasDownloads
          ? 'Click Download next to any .rar or .zip file to save it straight to your browser. Make sure Tailscale is connected on your device first — downloads run privately over Tailscale. For multi-part packs, download every part into the same folder before extracting. Download starts are counted (admins see the total, everyone sees their own), and parts of one pack clicked within 30 minutes count as a single start.'
          : 'This list shows every archive file and size inside the product folder, including multi-part sets such as .part01.rar or .r00 volumes.',
        target: '[data-tour="detail-files"]',
        view: 'detail'
      });
    }

    steps.push({
      id: 'detail-install',
      title: 'Product details & install guides',
      body: 'Check the developer, version date (dd/mm/yyyy), archive size, current value (£), and the “last version date check” line. Use ← Previous / Next → to step through products category by category, following the navigation bar order — plus ✓ Approved when an install has been tested. Clicking the developer or release group (“See other … apps”) filters the library to matches as a removable chip. Installation instructions start expanded: written steps can use headings, lists, bold, code and links, with screenshots shown inside the text (click one to enlarge) and any attached PDF, TXT or JPG guides listed below.',
      target: '[data-tour="detail-install"]',
      view: 'detail'
    });

    if (isAdmin) {
      steps.push({
        id: 'admin-editor',
        title: 'Editing products (admins)',
        body: 'Admins: Edit product (top right) sets the JPG image, developer, release group and tags (search-as-you-type, up to 20 — new names join the shared list), ✓ Tested successful install, version-date-checked date, and £ value, where the € button converts a euro amount using the rate set in Admin. It also covers the description, the installation instructions (Write and Preview tabs, a formatting toolbar, and paste-or-drag screenshots that appear inside the steps — drag the corner of a screenshot in Preview to make it smaller while keeping its shape, and click one on the product page to see it full size), PDF, TXT or JPG install files, and vendor, product and related links. Inside a folder, ✎ Folder image sets that folder card’s branded cover.',
        target: '[data-tour="detail-edit"]',
        view: 'detail'
      });
    }

    if (canUseTickets) {
      steps.push({
        id: 'detail-ticket',
        title: 'Stuck? Raise a ticket',
        body: 'If an install or product misbehaves, Raise Ticket here asks for your operating system, (for R2R releases) whether the relevant R2R tools are installed, a description, and up to five JPG screenshots. You can edit your ticket while it’s open — admins reply from Admin → Tickets, so keep an eye on the bell.',
        target: '[data-tour="detail-ticket"]',
        view: 'detail'
      });
    }
  }

  if (canUseTickets) {
    steps.push({
      id: 'notifications',
      title: 'The bell keeps you posted',
      body: 'The bell in the top bar collects notifications with an unread badge — ticket replies and status changes, wish-list decisions, and future announcements. Clicking one jumps you straight to the ticket or wish.',
      target: '[data-tour="notifications"]',
      view: 'library'
    });
  }

  if (isAdmin) {
    steps.push({
      id: 'admin-tools',
      title: 'Admin tools: audit, review & backups',
      body: 'Admins: this section holds Tickets, Metadata audit (products missing key details, shown as chips — Ignore tidies that report only) and Metadata review (reassign details left behind when a folder was moved or renamed), plus Manage developers. The profile button at the bottom of the sidebar opens the Admin panel: EUR→GBP rate, release groups, tag curation, per-account Pinned/Installed tracking, and Back up now or scheduled backups you can download.',
      target: '[data-tour="admin-nav"]',
      view: 'library',
      openSidebar: true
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
