# Goals

10/10 goals complete (100%)

- [x] 1. `Html` type and components
- [x] 2. Panic-free handlers
- [x] 3. Streamed pages
- [x] 4. Forms and cookies
- [x] 5. Sessions and CSRF
- [x] 6. Security headers by default
- [x] 7. Static assets
- [x] 8. Browser runtime
- [x] 9. Islands
- [x] 10. Guide and release

## Rules

- **Small.** Build a feature only when an app needs it. Put it in the library that owns it: cookies go in `rattle-http`, extractors in `rattle-axum`, page types here. Leave out anything a proxy or the browser already does well.
- **Fast by design.** Every goal should be as fast and lean as it can be, even before there are benchmarks. Write each response once, with few copies and few allocations. Stream where the page has slow parts. Ship the least JavaScript that works. Prefer work done at build time to work done per request.
- **Secure by default.** The safe path is the easy path. An unsafe choice needs a named, searchable call.
- **AI friendly.** One way to do each thing, typed at every boundary, with errors that say how to fix the problem.

## 1. `Html` type and components

`Html` is the only way to send markup. Text always goes in escaped, and raw markup needs a named, searchable call. Components are plain functions that return `Html`, such as `fn task_row(task: &Task) -> Html`, so the compiler checks every prop. Render straight into one buffer, with no tree in between. Prove the escaping as a contract if Rattle allows it.

## 2. Panic-free handlers

In Rattle a panic aborts the whole process, so one bad handler takes the server down for every user. Put `#![never_panics]` at the top of the app, and the compiler proves that none of its code can panic, or refuses to build it. This library, `rattle-axum`, and the libraries below them are proved the same way, so the proof covers the whole server.

## 3. Streamed pages

Send the head and page shell at once, then each slow section as it is ready, from a handler that takes `HtmlStream`. The browser fetches CSS and fonts while the server is still working.

## 4. Forms and cookies

`Form<T>` with `#[derive(FromForm)]` and the `Cookies` extractor in `rattle-axum`, and cookie parsing and `SetCookie` with safe defaults in `rattle-http`. Forms work without JavaScript.

## 5. Sessions and CSRF

Signed session cookies from `rattle-crypto`'s HMAC, with `HttpOnly`, `Secure`, and `SameSite=Lax`, and an expiry inside the signed value. `web::routes!` refuses cross-site requests that change state, from the `Sec-Fetch-Site` and `Origin` headers, so forms need no hidden tokens.

## 6. Security headers by default

A strict CSP with no inline scripts, Trusted Types, `X-Content-Type-Options`, `frame-ancestors`, and `Referrer-Policy` on every page. An app removes one only by naming it.

## 7. Static assets

Content-hashed file names, `Cache-Control: immutable`, `ETag`, and gzip at level 9, done once when the files load, so a request only looks a file up. Brotli waits until a measured need.

## 8. Browser runtime

`rattle.js`, about 4 KB and 1.5 KB gzipped, is the only script a page needs, and pages work without it. It reads attributes, so a handler sends HTML and writes no JavaScript:

| Attribute | Effect |
|---|---|
| `data-get="/url"`, `data-post="/url"` | On click, fetch the URL and swap the HTML in. |
| `data-target="#id"` | Swap into that element, not the one clicked. On a `<form>`, submit it with `fetch`. |
| `data-swap="outer"` | Replace the target itself, not its content. |
| `data-boost` | Same-site links inside follow with `fetch` and swap the body, keep history, and prefetch on hover. `data-no-boost` opts a part out. |

Swaps run inside View Transitions where the browser has them. HTML goes in only through a Trusted Types policy named `rattle`, and the CSP allows no other, so no other script can write HTML into the page. Fetches send `X-Rattle: 1` for a fragment and `X-Rattle: page` for a page; `web::is_fragment(&headers)` lets one handler answer both. A failure raises a `rattle:error` event, and a failed page load falls back to a normal one.

`scripts/test_runtime.sh` tests the runtime in jsdom (Node 20 or later).

## 9. Islands

An island is a Web Component in a server-rendered page. `page.island("task-chart", &props, |fallback| ...)` writes `<task-chart data-props="...">` with the props as JSON and a fallback body, which shows before the script runs and without scripts at all. Its script is an asset, written into the page with `assets.script("task-chart.js")`: a `<script type="module">` with the hashed path and an `integrity` hash, so the browser runs only the bytes the server hashed.

The CSP gives every island the same rules. Scripts load only from this origin, so a component library is vendored into the assets folder, not loaded from a CDN. HTML goes in only through the runtime's `rattle` Trusted Types policy, so a component builds its DOM with `createElement`, `textContent`, and `replaceChildren`, not `innerHTML`. Components the runtime swaps in come to life on their own, since the browser upgrades custom elements as they are added.

```js
// assets/task-chart.js
customElements.define("task-chart", class extends HTMLElement {
  connectedCallback() {
    const { open, done } = JSON.parse(this.dataset.props);
    const meter = document.createElement("meter");
    meter.max = open + done;
    meter.value = done;
    this.replaceChildren(meter);
  }
});
```

## 10. Guide and release

[GUIDE.md](../GUIDE.md) builds [`examples/tasks`](../examples/tasks/main.rt), a task list with sign-in, a step at a time, with a check at the end of each step so an AI agent can follow it as well as a person. CI builds the example. Releases are git tags on `main`, since Rattle has no crate registry.

## Later

These wait until the framework works and there is something to measure:

- Benchmarks against Next.js, Astro, SvelteKit, Leptos, Axum, Actix Web, and Go, then a speed check in CI
- An event-driven `serve` on `epoll` in `rattle-axum`, if the benchmarks show that thread-per-connection is the bottleneck
- A render cache, typed browser contracts, and anything else a measured need calls for
