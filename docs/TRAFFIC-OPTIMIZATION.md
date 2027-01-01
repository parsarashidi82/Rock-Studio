# Traffic optimization (main 0.22.0)

## Applied in this revision

- Growing Together campaign and world refresh loops now use a 60-second interval.
- Polling uses chained timeouts instead of fixed intervals, preventing overlapping refreshes.
- Background tabs and open modals skip periodic campaign/world refreshes.
- Shared campaign responses use a 60-second CDN cache with a 30-second stale-while-revalidate window.
- Anonymous world responses use a shared 60-second CDN cache. `Vary: Cookie` is only emitted for authenticated, private responses so anonymous responses remain share-cacheable.
- Project data already fresh in session storage is reused instead of immediately requesting `/api/projects` again on each app-shell mount.

## Deliberately not changed yet

- Authenticated world responses remain `private, no-store` because `liked_by_me` is personalized.
- The world API still transfers full Pixel Art payloads for returned islands. Splitting metadata from art / viewport-based loading requires coordinated API and Canvas-engine changes and should be implemented as a separate tested phase.
- Campaign GET still calculates its live count on a cache miss. The database-side counter and transaction redesign remains a separate high-priority task.
- This change does not alter the database schema, environment variables, Vercel rewrites, Blob behavior, or TiDB connection settings.

## Validation

- The existing standalone tests that do not require missing third-party packages passed (16 tests).
- Full test execution was blocked because dependencies are not installed in this workspace (`jsonwebtoken`, `nodemailer`, `mysql2`, `bcryptjs`).
- The available runtime is Node 22.16.0 while this project declares Node >=24. A full lint/build/test run must be completed with Node 24+ and installed dependencies before production deployment.
