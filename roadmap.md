# POS administration and reports
- [x] Extend shared state with browser-local configuration, records, products and sales persistence.
- [x] Add dynamic store branding and PIN-gated administration panels.
- [x] Add transactions, daily report printing and calendar history (physical printer not verified).
- [x] Connect currency, discounts and payment options to checkout; verify desktop and phone workflows.
- [x] Portability Stage B: standalone Node build config and scripts (Lovable config untouched).

## Order-taking details (current request)
- [x] Add required order type, optional pager number, and independent cart-item notes without changing sale calculations.
- [x] Preserve metadata through hold/recall and refresh; render it in KDS, customer display, receipts, and transaction details.
- [x] Verify compatibility, existing tests, browser flows, and standalone Node build; commit and report results.

## Finish Arabic/English update (current request)
- [x] Finish Admin translations and Arabic font; retain existing product names and Western digits.
- [x] Verify language persistence, unchanged checkout calculations, and Arabic/English desktop and phone screens.
- [x] Run tests (21 passed) and check preview errors (build OK); commit the update.
- Standalone Node production build was not rerun in this task; preview build and browser flows passed.

## Planned features: SAR & 15% VAT, Special Request Popover & Add-ons, Advance Ordering
- [x] Add SAR currency and configurable VAT rate (12% PH / 15% KSA presets) in POS settings without altering historical orders.
- [x] Replace inline cart notes with click-to-open Special Request dialog featuring admin-configured presets with optional add-on charges plus custom free-text note.
- [x] Add Advance Ordering ("Send to Kitchen (Unpaid)"), KDS UNPAID badge, Cashier Unpaid Orders settlement bar, and exclude unpaid orders from sales/EOD reports until paid.
- [x] Verify unit tests (24 passed), preview build (OK), standalone Node build (OK), and end-to-end browser flows (desktop & mobile, EN & AR).

## Multi-payment (Cash + Card split)
- [x] Add Cash + Card split payment option to Checkout and Unpaid Order settlement with auto-calculated remaining Card balance and Cash change handling.
- [x] Show per-method payment breakdown on receipts, transaction details, and End of Day / Calendar reports (including printable EOD) while preserving legacy single-method records.
- [x] Verify unit tests (28 passed), preview build (OK), standalone Node build (OK), and end-to-end browser flows (desktop & mobile, EN & AR).

## Shift & Cash Drawer Management
- [x] Add shift state, opening cash float, Cash In / Cash Out movements, and expected cash calculation (single cash + split cash + cash movements, excluding unpaid orders).
- [x] Add Shift & Cash Drawer modal (Open Shift, live X-Report, Cash In/Out entry, Close Shift Z-Report balancing with Over/Short discrepancy and print support).
- [x] Add Shift History tab in Reports panel with expandable Z-Reports and reprint support, plus full English/Arabic RTL translations.
- [x] Verify unit tests (31 passed), preview build (OK), standalone Node build (OK), and end-to-end browser flows (desktop & mobile, EN & AR).

## Database foundation — Phase 1
- [x] Enable Lovable Cloud without changing the local checkout or wiping browser records.
- [x] Create tenant-scoped settings, products, orders, shifts and movements with protected memberships and role policies.
- [x] Add cross-business shift-reference protection and barista status-only updates.
- [x] Verify live RLS/grants/triggers and anonymous-access denial on all seven tables; 35 tests passed, preview and standalone Node builds passed, browser cash checkout/change/refresh/stock checks passed.
- [x] Document database scope and preserve portable SQL plus generated configuration in the repository.
- Authenticated multi-business and per-role behavior tests remain unverified until sign-in/business setup; security-definition tests do not prove live tenant isolation.
- [ ] Seed/import catalog and existing sales after authenticated owner/business setup in Phase 2; no fabricated owner or production rows.
- [ ] Phase 2: authenticated POS persistence and multi-device verification; browser-local records are not yet backed up online.

## Database Phase 2 — authenticated POS persistence
- [ ] Add email/password sign-in, confirmation feedback, password recovery, and business setup; no personal profiles.
- [ ] Add explicit empty-business local import and separate Cloud device storage; never silently move local sales.
- [ ] Persist products/settings, checkout/unpaid settlement, KDS status, shifts and drawer movements with atomic, retry-safe writes.
- [ ] Add tenant-filtered live updates, role enforcement, visible saving/errors and safe sign-out.
- [ ] Verify tests, preview, standalone build and signed-in multi-device/tenant behavior where permitted; document limitations.
