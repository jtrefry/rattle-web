# Rattle Web

A web framework in [Rattle](https://github.com/anthropics/rattle) that aims to be the most secure, the most AI-friendly, and the fastest. Pages render on the server, update in the browser without full reloads, and ship almost no JavaScript.

It builds on the Rattle libraries: [`rattle-axum`](https://github.com/jtrefry/rattle-axum) for routing, extractors, and `serve`, [`rattle-http`](https://github.com/jtrefry/rattle-http) for HTTP/1.1 and streamed bodies, [`rattle-json`](https://github.com/jtrefry/rattle-json) for typed JSON, [`rattle-crypto`](https://github.com/jtrefry/rattle-crypto) for hashing and signing, and [`rattle-gzip`](https://github.com/jtrefry/rattle-gzip) for compression. [`rattle-tiny-api`](https://github.com/jtrefry/rattle-tiny-api) stays a framework for JSON APIs. This repo is for pages.

## Progress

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

## Goals

### 1. `Html` type and components

`Html` is the only way to send markup. Text always goes in escaped, and raw markup needs a named, searchable call. Components are plain functions that return `Html`, such as `fn task_row(task: &Task) -> Html`, so the compiler checks every prop. Render straight into one buffer, with no tree in between. Prove the escaping as a contract if Rattle allows it.

### 2. Panic-free handlers

In Rattle a panic aborts the whole process, so one bad handler takes the server down for every user. Mark each handler and component `#[never_panics]`, and the compiler proves it cannot panic or refuses to build it. Every `Html` method is marked and proved, so a page built from them qualifies. Rattle does not let a trait require the mark, so the router cannot insist on it: the mark goes on each handler, where a reviewer or a search for `never_panics` can see it. Rattle cannot start processes, so a crash is left to the platform to restart, as Cloud Run and systemd do.

### 3. Streamed pages

Send the head and page shell at once, then each slow section as it is ready, using `Response::streaming` from `rattle-http`. The browser fetches CSS and fonts while the server is still working.

### 4. Forms and cookies

`Form<T>` with `#[derive(FromForm)]` and the `Cookies` extractor in `rattle-axum`, and cookie parsing and `SetCookie` with safe defaults in `rattle-http`. Forms work without JavaScript.

### 5. Sessions and CSRF

Signed session cookies from `rattle-crypto`'s HMAC, with `HttpOnly`, `Secure`, and `SameSite=Lax`, and an expiry inside the signed value. `web::router` turns on `require_same_origin`, which refuses cross-site requests that change state from the `Sec-Fetch-Site` and `Origin` headers, so forms need no hidden tokens.

### 6. Security headers by default

A strict CSP with no inline scripts, Trusted Types, `X-Content-Type-Options`, `frame-ancestors`, and `Referrer-Policy` on every page. An app removes one only by naming it.

### 7. Static assets

Content-hashed file names, `Cache-Control: immutable`, `ETag`, and gzip at level 9, done once when the files load, so a request only looks a file up. Brotli waits until a measured need.

### 8. Browser runtime

`rattle.js`, about 4 KB and 1.5 KB gzipped, is the only script a page needs, and pages work without it. It reads attributes, so a handler sends HTML and writes no JavaScript:

| Attribute | Effect |
|---|---|
| `data-get="/url"`, `data-post="/url"` | On click, fetch the URL and swap the HTML in. |
| `data-target="#id"` | Swap into that element, not the one clicked. On a `<form>`, submit it with `fetch`. |
| `data-swap="outer"` | Replace the target itself, not its content. |
| `data-boost` | Same-site links inside follow with `fetch` and swap the body, keep history, and prefetch on hover. `data-no-boost` opts a part out. |

Swaps run inside View Transitions where the browser has them. HTML goes in only through a Trusted Types policy named `rattle`, and the CSP allows no other, so no other script can write HTML into the page. Fetches send `X-Rattle: 1` for a fragment and `X-Rattle: page` for a page; `web::is_fragment(&headers)` lets one handler answer both. A failure raises a `rattle:error` event, and a failed page load falls back to a normal one.

`scripts/test_runtime.sh` tests the runtime in jsdom (Node 20 or later).

### 9. Islands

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

### 10. Guide and release

[GUIDE.md](GUIDE.md) builds [`examples/tasks`](examples/tasks/main.rt), a task list with sign-in, a step at a time, with a check at the end of each step so an AI agent can follow it as well as a person. CI builds the example. Releases are git tags on `main`, since Rattle has no crate registry.

## Public API

- `Html`, every method proved `#[never_panics]`, with `text`, `number`, `element`, `element_text`, `void`, `append`, `doctype`, and `Html::trusted` for markup the program vouches for. Text and attribute values are always escaped, tags always balance, URL attributes refuse schemes other than `http`, `https`, and `mailto`, and `on*` attributes are left out.
- `IntoResponse` for `Html`, with `text/html` and the security headers.
- `stream(sections)` for a page sent section by section.
- `secure(response)`, `PAGE_HEADERS`, and `CONTENT_SECURITY_POLICY`.
- `Assets`, with `new`, `load_dir`, `load_live`, `add`, `path`, `get`, `respond`, `respond_plain`, and `route`. `load_live` is for a developer's machine: files are read again for each request, and `path` gives plain names.
- `Sessions`, with `new`, `start`, `read`, `end`, `cookie_name`, and `lifetime`.
- `Passkeys`, with `new`, `issue`, `register`, `verify`, `redeem`, and `site`: sign-in with a face, fingerprint, or device PIN, and no password or email.
- `router(state)`: a `Router` that refuses cross-site posts, sends the security headers with every response, and does not start with a route that neither takes `SignedIn` nor says `.public()`. `router_with(state, headers)` changes some of the headers.
- `SignedIn`, the extractor for the caller's account, from the `Accounts` trait on the app's state.
- `typescript(&router)`: a TypeScript client made from the routes' own types. It has a type for each JSON type, `api("PUT /me/username", {username})`, and `connect("/ws", hear)`, and it checks every answer and message as it arrives.
- `redirect(path)`: `303 See Other` to a path on this site only.
- `Assets::script(name)`: a module script tag with Subresource Integrity. `Html::island(tag, &props, body)`: a Web Component with JSON props and a fallback.
- `Assets::add_runtime` adds `rattle.js`; `is_fragment(&headers)` tells a fragment request from a page.

### Forms and sessions

```rust
#[derive(FromForm)]
struct Login {
    email: String,
    password: String,
    remember: bool,
}

fn login(State(app): State<App>, Form(login): Form<Login>) -> Response {
    let Some(user) = app.users.check(&login.email, &login.password) else {
        return (StatusCode::UNAUTHORIZED, "wrong email or password").into_response();
    };
    let mut response = redirect("/");
    app.sessions.start(&mut response, &user.id);
    response
}

fn home(State(app): State<App>, cookies: Cookies) -> Html {
    let user = app.sessions.read(&cookies);
    // ...
}

let router = web::router(app).post("/login", login).public().get("/", home).public();
```

A session holds one short value, such as a user id, signed with a key of at least 32 bytes. The server stores nothing. A changed, foreign, or expired cookie reads as no session. Keep the key out of the source, and change it to end every session at once.

### Passkeys

```rust
let passkeys = Passkeys::new("https://example.com", &key)?;

// Add one. The browser passes the challenge to navigator.credentials.create.
let challenge = passkeys.issue(&format!("create:{user}"))?;
let passkey = passkeys.register(&format!("create:{user}"), &client_data, &authenticator_data)?;

// Sign in. Look the passkey up by the id the browser sends, then check it.
let challenge = passkeys.issue("sign-in")?;
passkeys.verify("sign-in", &stored.public_key, &client_data, &authenticator_data, &signature)?;
app.sessions.start(&mut response, &stored.user);
```

The app stores each `Passkey`: an id, a public key, and whether it is backed up. None is a secret. A challenge works once, for one purpose, for five minutes, and is signed, so the server keeps nothing until an answer passes. The used ones are remembered in this process, so run one process for each site, or send a sign-in's two requests to the same one.

- Ask the browser for `alg: -7` (ES256), `userVerification: "required"`, `residentKey: "required"`, and `attestation: "none"`. Send the parts in base64url, with `response.getAuthenticatorData()` for a new passkey.
- Passkeys belong to the host for good. Choose the domain first.
- `backed_up` is false for a passkey that lives on one device. Ask for a second one, or losing the device loses the account.
- `issue` and `redeem` also make a one-time pass. Ask for a passkey again before a change to the account's passkeys, since a stolen session cookie should not be enough.

```rust
fn task_row(page: &mut Html, task: &Task) {
    page.element("li", &[("class", "task")], |li| {
        li.element_text("a", &[("href", task.link.as_str())], &task.title);
    });
}

fn tasks(State(app): State<App>) -> Html {
    let mut page = Html::new();
    page.doctype().element("html", &[("lang", "en")], |html| {
        html.element("head", &[], |head| {
            head.void("link", &[("rel", "stylesheet"), ("href", app.css.as_str())]);
        });
        html.element("ul", &[], |ul| {
            for task in app.db.tasks() {
                task_row(ul, &task);
            }
        });
    });
    page
}

let assets = Assets::load_dir("/assets", Path::new("public"))?;
let app = App { css: assets.path("app.css").unwrap_or_default(), db };
let router = assets.route(Router::from_state(app).get("/", tasks));
```

### Handlers that never panic

```rust
#[never_panics]
fn task(State(app): State<App>, Path(id): Path<String>) -> Html {
    let mut page = Html::new();
    page.element("main", &[("data-id", id.as_str())], |main| {
        for title in &app.titles {
            main.element_text("h2", &[], title);
        }
        main.number(i64::try_from(app.titles.len()).unwrap_or(i64::MAX));
    });
    page
}
```

If a marked function could panic, the build fails with "`task` has goals that proofs/ doesn't answer". The usual causes and fixes:

| Cause | Use instead |
|---|---|
| `items[i]`, `&text[a..b]` | `items.get(i)`, `text.get(a..b)` |
| `a + b`, `a - b`, `a * b` | `saturating_add`, `checked_sub`, `checked_mul` |
| `a / b`, `a % b` | `checked_div`, `checked_rem` |
| `format!`, `to_string` | `Html::number`, `Html::text`, `String::from` |
| `x -= 1` inside `while x > 0` | `x = x.saturating_sub(1)` |
| `unwrap`, `expect` | `unwrap_or`, `match`, `if let` |

Loops, `push`, `clone`, `get`, iterator adaptors such as `filter` and `count`, and calls to closures all prove without help.

Components are plain functions that write into a `&mut Html`, so a page renders into one buffer with no tree in between. Every page gets a strict CSP with Trusted Types, `nosniff`, `frame-ancestors 'none'`, a referrer policy, and COOP. Set a header again by name after the page is built to change it.

`Assets` hashes each file with SHA-256 for its name, and gzips text formats once at level 9 when that saves at least a twentieth. Requests get `immutable` caching, `ETag` and `304`, and gzip when the client accepts it.

## Later

These wait until the framework works and there is something to measure:

- Benchmarks against Next.js, Astro, SvelteKit, Leptos, Axum, Actix Web, and Go, then a speed check in CI
- An event-driven `serve` on `epoll` in `rattle-axum`, if the benchmarks show that thread-per-connection is the bottleneck
- A render cache, typed browser contracts, and anything else a measured need calls for

## Build and test

Develop on x86-64 Linux, with the Rattle compiler and the libraries above cloned beside this repo.

```
bazel test //...
scripts/test_runtime.sh
TASKS_SESSION_KEY=$(openssl rand -hex 32) bazel run //:tasks
```

The first runs the proved Rust tests and builds the example, the second tests `rattle.js` in jsdom (Node 20 or later), and the third serves the example on http://127.0.0.1:3000.

## Limits

- **No TLS in Rattle.** A proxy or load balancer terminates HTTPS.
- **x86-64 Linux only.** Browsers run JavaScript, not Rattle.
- **Proofs cover memory safety by default.** A guarantee called proved needs a contract to back it.

## License

MIT License.
