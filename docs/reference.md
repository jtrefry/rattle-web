# Reference

What the library offers. [GUIDE.md](../GUIDE.md) builds an app with it, step by step.

## Public API

- `routes!`: the table of routes. It refuses cross-site posts, sends the security headers with every response, and does not build with a route that neither starts with `SignedIn` nor says `public`. The app's state implements `Site`, whose `headers` changes some of the headers.
- `Html`, with `text`, `number`, `element`, `element_text`, `void`, `append`, `doctype`, and `Html::trusted` for markup the program vouches for. Text and attribute values are always escaped, tags always balance, URL attributes refuse schemes other than `http`, `https`, and `mailto`, and `on*` and `srcdoc` attributes are left out. Escaping does not make `script` and `style` safe, so put nothing from a request there. `Html` is in [rattle-html](https://github.com/jtrefry/rattle-html), so an email can use it too.
- `Page(html)`: a page as an answer, with `text/html`.
- `HtmlStream`, the extractor for a page sent section by section.
- `PAGE_HEADERS`, and `CONTENT_SECURITY_POLICY`.
- `Assets`, with `new`, `load_dir`, `load_live`, `add`, `path`, `get`, `respond`, and `respond_plain`. `load_live` is for a developer's machine: files are read again for each request, and `path` gives plain names.
- `Sessions`, with `new`, `start`, `read`, `end`, `cookie_name`, and `lifetime`. `start` and `end` give a cookie to add to the reply.
- `Passkeys`, with `new`, `issue`, `register`, `verify`, `redeem`, and `site`: sign-in with a face, fingerprint, or device PIN, and no password or email.
- `SignedIn`, the extractor for the caller's account, from the `Accounts` trait on the app's state.
- `typescript::<App>()`: a TypeScript client made from the routes' own types. It has a type for each JSON type, `api("PUT /me/username", {username})`, whose last argument holds the values for the path and the query, and `connect("/ws", hear)`, and it checks every answer and message as it arrives.
- `redirect(path)`: `303 See Other` to a path on this site only.
- `Assets::script(name)`: a module script tag with Subresource Integrity. `html.island(tag, &props, body)`, from the trait `web::Islands`: a Web Component with JSON props and a fallback.
- `Assets::add_runtime` adds `rattle.js`; `is_fragment(&headers)` tells a fragment request from a page.

### Forms and sessions

```rust
#[derive(FromForm)]
struct Login {
    email: String,
    password: String,
    remember: bool,
}

fn login(State(app): State<App>, Form(login): Form<Login>) -> Result<With<Response>, HttpError> {
    let Some(user) = app.users.check(&login.email, &login.password) else {
        return Err(HttpError::unauthorized("wrong email or password"));
    };
    Ok(with(redirect("/")).cookie(app.sessions.start(&user.id)))
}

fn home(State(app): State<App>, cookies: Cookies) -> Page {
    let user = app.sessions.read(&cookies);
    // ...
}

web::routes! { App {
    GET "/" public => home,
    POST "/login" public => login,
} }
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
Ok(with(redirect("/")).cookie(app.sessions.start(&stored.user)))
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

fn tasks(State(app): State<App>) -> Page {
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
    Page(page)
}

fn asset(State(app): State<App>, Path(file): Path<String>, headers: HeaderMap) -> Response {
    app.assets.respond(&file, &headers)
}

impl Site for App {}

web::routes! { App {
    /// The list
    GET "/" public => tasks,
    GET "/assets/{file}" public => asset,
} }
```

### Apps that never panic

Start the app's root file with `#![never_panics]`, and copy this repo's `proofs/Lib.antt` into its `proofs` folder, which lets the compiler prove ordinary code by itself. If something could panic, the build fails with "`task` has goals that its tactic doesn't prove", and names the line. The usual causes and fixes:

| Cause | Use instead |
|---|---|
| `items[i]`, `&text[a..b]` | `items.get(i)`, `text.get(a..b)`, `split_at_checked` |
| `a + b`, `a - b`, `a * b` | `saturating_add`, `checked_sub`, `checked_mul` |
| `a / b`, `a % b`, where `b` is not a constant | `checked_div`, `checked_rem` |
| `unwrap`, `expect` | `?`, `unwrap_or`, `match`, `let else` |
| `Mutex`, `thread::spawn`, `println!`, `eprintln!`, `Instant`, `HashMap` | `axum::Mutex`, `axum::spawn`, `axum::print`, `axum::log`, `axum::Moment`, `axum::Dict` |

Loops, `push`, `clone`, `get`, `format!`, iterator adaptors such as `filter` and `count`, and calls to closures all prove without help.

Components are plain functions that write into a `&mut Html`, so a page renders into one buffer with no tree in between. Every page gets a strict CSP with Trusted Types, `nosniff`, `frame-ancestors 'none'`, a referrer policy, and COOP. A handler changes one with `with(page).header(name, value)`, and a site with `Site::headers`.

`Assets` hashes each file with SHA-256 for its name, and gzips text formats once at level 9 when that saves at least a twentieth. Requests get `immutable` caching, `ETag` and `304`, and gzip when the client accepts it.

## The browser runtime

`rattle.js`, about 4 KB and 1.5 KB gzipped, is the only script a page needs, and pages work without it. It reads attributes, so a handler sends HTML and writes no JavaScript:

| Attribute | Effect |
|---|---|
| `data-get="/url"`, `data-post="/url"` | On click, fetch the URL and swap the HTML in. |
| `data-target="#id"` | Swap into that element, not the one clicked. On a `<form>`, submit it with `fetch`. |
| `data-swap="outer"` | Replace the target itself, not its content. |
| `data-boost` | Same-site links inside follow with `fetch` and swap the body, keep history, and prefetch on hover. `data-no-boost` opts a part out. |

Swaps run inside View Transitions where the browser has them. HTML goes in only through a Trusted Types policy named `rattle`, and the CSP allows no other, so no other script can write HTML into the page. Fetches send `X-Rattle: 1` for a fragment and `X-Rattle: page` for a page; `web::is_fragment(&headers)` lets one handler answer both. A failure raises a `rattle:error` event, and a failed page load falls back to a normal one.
