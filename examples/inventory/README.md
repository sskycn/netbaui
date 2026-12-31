# Studio inventory integration

This independent Python 3 and SQLite application serves a compiled inventory site on loopback. It starts with an empty database. There are no embedded accounts or sample orders. Neither Python nor SQLite is a UI library or CLI dependency.

1. In a minimal project, import `products.json`, `categories.json` and `suppliers.json` in the OpenAPI wizard. Use their filenames without extensions as page slugs and `/api` as the base. Enable delete, map sorting to `sort` and `direction` and optionally set the product bulk action path to `/products/batch-delete`. The wizard prefixes the API base.
2. Select the inventory template in **应用**, enable the server session and use `admin` for master data writes and `admin,clerk` for posting. A viewer may read data. Generate, review and deliver a server release at base `/`.
3. In this directory create a private database **outside the web root**. Use a password of at least twelve characters.

```sh
python3 server.py --db ./private.sqlite --account operator --role admin
python3 server.py --db ./private.sqlite --root /path/to/project/release-server
```

Open the printed address. Add a category, supplier and products. Use the exact category name. Purchase stock before selling it. Repeat the account command with different names for other roles. Run `python3 test_http.py` for the HTTP and concurrency tests.

## Service contract

* `POST /api/login` accepts a same-origin HTML form. Session cookies expire in 15 minutes. `GET /api/session` returns the current account and roles. `POST /api/logout` revokes the session.
* `GET /api/stock` returns items with decimal strings for unit price and current value. `GET /api/orders` returns posted lines and totals. Append `?requestId=...` to look up a receipt for the signed-in account.
* `POST /api/orders` takes a unique `requestId`, `kind` of `purchase` or `sale`, a supplier ID for purchases and 1–1000 distinct lines with product ID, positive whole quantity and quoted decimal price. The server verifies prices against the catalog and calculates with integer cents. One SQLite transaction commits the stock and receipt together. Success returns 201. Replaying the same business data as the same account returns 204. A reused key with a different payload returns 409. Invalid stock or price returns 422 without partial writes.
* An uncertain client result must be reconciled or retried with the same key. Session storage alone cannot prevent duplicate postings across independently created documents. Reports value current inventory at catalog prices and sales at posted prices.

This host is for local integration. For a public installation supply your own HTTPS service with deployment-specific identity, permissions, auditing, rate limits and backups. Never publish the database or the project root.

## Bounded reads and receipt verification

The generated order list uses `GET /api/orders?view=page&page=1&limit=20`. The response has `items` and `total`. Add `kind=sale` or `kind=purchase`, a customer or order number in `q`, and inclusive ISO dates in `from` and `to`. Page size is capped at 200. Fetch lines with `view=detail&id=42`. The unqualified endpoint retains the full legacy collection for older clients computing totals locally. Use explicit views on large datasets. Use `view=summary` for exact filtered group totals. The inventory report requests `/api/stock?view=summary` and a separate product page. Existing databases backfill the order index on startup.

The posting page persists the original document in IndexedDB for the current origin, account and page. Recovery is local to the browser profile. The authenticated client sends an account hint to detect an account change in a different tab. Only the server session grants access. A receipt lookup returns `business` from the stored request, including the original operation, supplier, product IDs, quantities and prices. A mismatched receipt or HTTP 409 keeps the snapshot locked. Use the picker to review outstanding requests and start a separate document when necessary. Do not re-enter an uncertain transaction under a new key. Run `python3 -B benchmark.py` from the repository example to measure a disposable ledger with 100,000 real postings.

## Reconciliation and migration

Keep an unconfirmed document until the backend confirms its identity and line values. On a conflict, compare the displayed original and receipt. Check the actual posting with the operator, acknowledge it and archive the original, optionally copying its lines into a new editable draft. This is one IndexedDB transaction. The copy has no pending request ID and sends nothing until submitted. A copy can still cause a second business posting if you submit it without checking the original.

An unfiltered legacy `GET /api/orders` retains the complete result and returns `X-Order-View: legacy-full` and a migration Link. Preview the count and number of pages with `?view=migration`. Move lists to `view=page`, fetch lines by `view=detail&id=…` and use `view=summary` or `view=categories` for totals. A multi-category document contributes once per category and its lines contribute only their own amounts. Older lines with no category snapshot appear under `未记录分类`. Date and kind filters use transactional daily totals. Free text may require a journal scan.

Back up the database before upgrading. First startup backfills historical rows. Run `python3 server.py --db ledger.sqlite --totals check` for a full comparison against receipts. The explicit `--totals rebuild` option repairs derived totals in one transaction. Neither operation changes stock or receipts. Run `python3 -B benchmark.py` to exercise 100,000 postings on a disposable database.
