# Audio Software Inventory — Design Outline

## Purpose
A desktop-oriented web app for cataloging audio production software already owned, including current versions, installation information, product images, and DAW test status. A separate wishlist tracks potential future purchases.

The app is intended to run as a Docker container on an Unraid server. During development, the app should also be usable through the Arena preview.

## Main areas

### Owned catalog
- The catalog is the default landing view and initially displays all owned products.
- Default presentation: product-card layout.
- Each card places the product image on the left and key product information on the right.
- Provide an alternate compact list view, with items grouped or sortable by category. Selecting an item opens its detail page.
- Search by product name, vendor, or category.
- Default sort is by product name, with the vendor included in the displayed name (for example, **FabFilter Pro-R 2**) so similarly named products are easier to recognize.

### Product details
Each owned product should support:
- Product name
- Reusable vendor reference
- One or more user-managed categories
- Current installed/owned version only (no version history required)
- Product-page URL
- Optional uploaded JPG product/interface image
- Installation information, including the ability to view an associated `.txt` or `.nfo` file in the browser without downloading it
- DAW test status: a simple pass checkbox for each of Reaper, Pro Tools, and Studio One

### Vendors
- Vendors are stored as reusable records and selected by products, rather than entered as repeated free text.
- This is intended to improve consistency and data integrity.

### Categories
- Users can create and manage their own categories.
- A product can belong to multiple categories.
- Search and browsing should use these category associations without duplicating product records.

### Wishlist
- Separate from the owned catalog; wishlist entries are not represented as owned products.
- Use the same product-card layout and general product/detail structure for consistency.
- Wishlist-specific information: product link and notes.

## File and deployment considerations
- Uploaded images and installation-reference files must persist outside the replaceable container layer, using persistent storage suitable for an Unraid Docker deployment.
- Text `.txt` and `.nfo` files should be presented as readable browser content associated with the relevant product. Treat uploaded content as data, not executable content; render it safely as plain text.
- Design for desktop use; phone optimization is not a requirement.
- Arena preview should work during development, while the eventual deployment remains containerized for Unraid.

## Explicitly out of scope / not requested so far
- Version history: only the version currently owned is needed.
- DAW test dates or per-test notes: simple pass ticks only for now.
- Automatic inventory import: entries will be added manually.
- Wishlist pricing or purchase tracking: not requested; wishlist needs product link and notes.

## Decisions still open
These have not been settled in discussion and should be confirmed before implementation where relevant:
- Whether the list view should be grouped by category, sorted by category, or offer both.
- Whether the app should remember the last selected view, or always start in the default card view (the default landing view is agreed; view persistence is not).
- Any additional product fields, such as license/serial notes or installer location (not currently agreed).
- How product removal should work, including whether deleting a vendor/category referenced by products should be blocked or require reassignment.
- Backup/export expectations and authentication/access control for the home network.

## Product naming convention
Store vendor and product name separately. Display them together as `Vendor Product` in cards and default product-name sorting, while allowing searches to match either field. This preserves a recognizable name without sacrificing structured vendor data.
