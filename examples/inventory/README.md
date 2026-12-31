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
