# Runs page: a local read-only server on node:http, plain browser code, polling

Status: accepted
Date: 2026-12-25
Issue: Vacancy reader runs page: list, group by site, filter by status (#18)
Affects: a later page for vacancy groups; vacancy reader

## Context

Each fetch run is its own folder `vacancy-reader/runs/<job-id>/`, and there is no shared index, because parallel sessions must not write to one file. Runs were visible only through the CLI. The page has to show runs in progress, so a generated static HTML file was rejected: it would have to be rebuilt after every change. The run folders hold third-party data: URLs, error texts and whole HTML pages.

## Decision

- The page is a local web server of the module, `npm run ui`, on `node:http` with no web framework. The browser code is plain HTML, CSS and JS with no build step; `tsc` checks the JS through JSDoc types.
- The server reads the run folders on every request and keeps no index and no cache. It is read-only: only `GET` and `HEAD`. Starting a fetch stays in the CLI.
- Live updates are polling: the page asks a JSON endpoint every 2 seconds and changes only the elements whose data changed. Server-sent events and file watching were rejected: more code and state for the same result with one local user.
- A run opens as a page of the server that lists the files of its folder. Files are served as `text/plain` with `nosniff`; `page.html` is never rendered.
- The server binds to 127.0.0.1 and checks the `Host` header against DNS rebinding. Job ids must match the known format, and a file is served only when its name equals a name in the folder listing.
- View and filters live in the URL query.
- The filter "Sites without a rule" uses only a recorded `extraction.has_rule: false`. A run that never got to the rule lookup (failed, queued, running, unreadable) is not listed, even when its label says that the site has no rule now.

## Consequences

- No new dependencies.
- Every poll reads all `status.json` files, in batches so that it does not run out of file handles. This is fine for hundreds of runs; for many thousands the server needs a cache.
- Another local page can reuse `router.ts`, `files.ts`, `host.ts` and `respond.ts` from `vacancy-reader/src/ui/`, and must follow the same security rules.
- An action that changes data (such as starting a fetch) would need protection against cross-site requests first, which a read-only server does not need.
