# Progress

The goals that all our repos share are in [rattle-framework](https://github.com/jtrefry/rattle-framework/blob/main/docs/goals.md). This page shows what is done in this one: 10 of 10 (100%).

- [x] 1. HTML that is always escaped, and components as plain functions
- [x] 2. Handlers that are proven never to panic
- [x] 3. Pages that are sent in parts
- [x] 4. Forms and cookies
- [x] 5. Sessions, now in [rattle-framework-session](https://github.com/jtrefry/rattle-framework-session), and protection against requests from other websites
- [x] 6. Security headers on every page
- [x] 7. CSS, images and scripts, compressed and cached
- [x] 8. A small script that updates part of a page
- [x] 9. Web components for parts that need JavaScript
- [x] 10. A guide, and an example that CI builds

[The reference](reference.md) explains how each of these works.

## What guides our decisions

- **Send little to the browser.** Pages work without JavaScript, and the framework's own script is very small. We leave out what a browser or a proxy already does well.
- **Do work once.** Files are compressed when the app starts, not on every request, and each page is written into memory only once.

## Later

We want to measure before we do any of these:

- Compare the speed with Next.js, Astro, SvelteKit, Leptos, Axum, Actix Web and Go, and then check the speed in CI
- Handle many connections with fewer threads, if the measurements show that threads are the limit
- Keep finished pages in memory, if the measurements show that it helps
