# Build a task list with Rattle Web

This guide builds [`examples/tasks/main.rt`](examples/tasks/main.rt), a task list with sign-in, one step at a time. Each step names what it adds and what to check. The finished file is in the repo and CI builds it, so when this guide and the file disagree, trust the file and report the difference.

It is written for people and AI agents alike. Every step ends in a command whose output tells you whether the step worked.

## 0. Set up

You need x86-64 Linux, `git`, `python3`, and [Bazelisk](https://github.com/bazelbuild/bazelisk) installed as `bazel`. This makes a folder with a small site that works, and fetches the compiler and the libraries into it:

```sh
git clone https://github.com/jtrefry/rattle-framework
python3 rattle-framework/scripts/app.py new tasks --web
cd tasks
bazel test //...
```

The first build also checks the proofs of Rattle's own library, which takes 10 minutes or more. Later builds reuse them. [Start an app](https://github.com/jtrefry/rattle-framework/blob/main/docs/start.md) says what is in the folder, and how to work without the script.

Check: the test passes.

## 1. A page

Put this in `src/main.rt`:

```rust
#![dialect(Rust)]
#![never_panics]

use std::net::SocketAddr;
use std::process::ExitCode;
use axum::{ServeConfig, State};
use web::{Html, Page, Site};

#[derive(Clone)]
struct App {}

impl Site for App {}

web::routes! { App {
    /// The list
    GET "/" public => home,
} }

fn home(State(_app): State<App>) -> Page {
    let mut page = Html::new();
    page.doctype().element("html", &[("lang", "en")], |html| {
        html.element("head", &[], |head| {
            head.element_text("title", &[], "Tasks");
        });
        html.element("body", &[], |body| {
            body.element_text("h1", &[], "Tasks");
        });
    });
    Page(page)
}

fn main() -> ExitCode {
    axum::exit(axum::run(App {}, SocketAddr::from(([127, 0, 0, 1], 3000)), ServeConfig::new()))
}

#[cfg(test)]
mod tests;
```

And its test in `src/tests.rt`. `axum::call` answers a request with no network:

```rust
use axum::http::{HeaderMap, Method, Request, Response, Uri, Version};

use crate::App;

fn app() -> App {
    App {}
}

fn send(app: &App, method: Method, path: &str, headers: &[(&str, &str)], form: &str) -> Response {
    let mut all = HeaderMap::new();
    all.insert("Content-Type", "application/x-www-form-urlencoded");
    for (name, value) in headers {
        all.insert(*name, *value);
    }
    axum::call(app, &Request::new(method, Uri::parse(path).unwrap(), Version::Http11, all, form.as_bytes().to_vec()))
}

fn page(app: &App, headers: &[(&str, &str)]) -> String {
    let response = send(app, Method::Get, "/", headers, "");
    assert_eq!(response.status().as_u16(), 200);
    String::from_utf8(response.body().to_vec()).unwrap()
}

#[test]
fn the_page_has_a_heading() {
    assert!(page(&app(), &[]).contains("<h1>Tasks</h1>"));
}
```

When `App` gets a new field in a later step, give it a value in `app()` too.

`Html` is markup, and `Page(...)` sends it as the answer. `Html` escapes every text and attribute value, drops `on*` and `srcdoc` attributes, and turns `javascript:` and other unsafe URLs into `about:invalid`. There is no way to write raw markup except `Html::trusted`, so a search for `trusted` finds every place that needs review. Put nothing from a request inside `script` or `style`: browsers do not read those as text. `web::routes!` sends every response with the security headers: a strict Content Security Policy, `nosniff`, `X-Frame-Options: DENY`, and others.

`web::routes!` is the list of routes, with a comment on each to say what it is for. It refuses cross-site posts with `403`. That is the CSRF protection, so forms need no hidden tokens. A route must say `public` or start with a signed-in caller (step 8), or the build fails.

Check: `bazel test //...` passes. After `bazel run //:tasks`, `curl -i http://127.0.0.1:3000/` shows `200`, the `Content-Security-Policy` header, and the page.

## 2. Code that never panics

A panic in Rattle aborts the whole process, so one bad handler takes the server down for every user. `#![never_panics]` at the top of the file makes the compiler prove that nothing in the app can panic. Components are plain functions that write into a `&mut Html`:

```rust
#[derive(Clone)]
struct Task {
    title: String,
    done: bool,
}

fn task_item(list: &mut Html, id: usize, task: &Task) {
    let toggle = format!("/tasks/{id}/toggle");
    list.element("li", &[("class", if task.done { "done" } else { "open" })], |item| {
        item.element_text("span", &[], &task.title);
        item.element("form", &[("method", "post"), ("action", toggle.as_str())], |form| {
            form.element_text("button", &[], if task.done { "Reopen" } else { "Done" });
        });
    });
}
```

If the build says "`task_item` has goals that its tactic doesn't prove", something on the line it names could panic. The table ["Apps that never panic"](docs/reference.md#apps-that-never-panic) lists the usual causes and what to write instead: `get` for indexing, `saturating_add` for `+`, `?` for `unwrap`.

Check: `bazel build //:tasks` passes. Then add `let _ = task.title.as_bytes()[999];` to `task_item` and see the build refuse it. Take it out again.

## 3. State and a list

Shared state goes in `App`. Handlers get a clone through `State`, so wrap anything large in `Arc`, and anything mutable in `Arc<Mutex<...>>` with `axum::Mutex`, whose `lock()` cannot fail:

```rust
#[derive(Clone)]
struct App {
    tasks: Arc<Mutex<Vec<Task>>>,
}

fn task_list(tasks: &[Task]) -> Html {
    let mut out = Html::new();
    out.element("section", &[("id", "tasks")], |section| {
        section.element("ul", &[], |list| {
            for (id, task) in tasks.iter().enumerate() {
                task_item(list, id, task);
            }
        });
    });
    out
}
```

In `home`, add the list with `body.append(&task_list(&app.tasks.lock()))`. A real app keeps its data with [rattle-store](https://github.com/jtrefry/rattle-store), in files or in PostgreSQL.

## 4. Forms

Derive `FromForm` for what a form sends, and take it with the `Form` extractor:

```rust
use axum::{Form, FromForm, HttpError};
use axum::http::Response;
use web::redirect;

#[derive(FromForm)]
struct NewTask {
    title: String,
}

fn add(State(app): State<App>, Form(new): Form<NewTask>) -> Result<Response, HttpError> {
    let title = new.title.trim();
    if title.is_empty() || title.len() > 200 {
        return Err(HttpError::bad_request("a title is 1 to 200 characters"));
    }
    app.tasks.lock().push(Task { title: title.to_string(), done: false });
    Ok(redirect("/"))
}
```

Fields can be `String`, integers, `bool` (a checkbox: present means checked), `Option<T>` (absent or blank is `None`), and `Vec<String>` (every value). A missing, repeated, or malformed field answers `422` and names the field, such as `{"error":"title: missing field"}`. A body that is not a form answers `415`. `redirect` answers `303 See Other`, and only to a path on this site.

Add the form to the page, and the route to the table:

```rust
body.element("form", &[("method", "post"), ("action", "/tasks")], |form| {
    form.void("input", &[("name", "title"), ("placeholder", "New task"), ("required", "")]);
    form.element_text("button", &[], "Add");
});
```

```rust
    /// Add a task
    POST "/tasks" public => add,
```

Test what a stranger might send, not only what the form does:

```rust
#[test]
fn a_task_is_added_and_escaped() {
    let app = app();
    assert_eq!(send(&app, Method::Post, "/tasks", &[], "title=%3Cb%3E+milk").status().as_u16(), 303);
    assert!(page(&app, &[]).contains("&lt;b&gt; milk"));
    assert_eq!(send(&app, Method::Post, "/tasks", &[], "title=+").status().as_u16(), 400);
}

#[test]
fn another_site_cannot_add_one() {
    let app = app();
    assert_eq!(send(&app, Method::Post, "/tasks", &[("Origin", "https://evil.test")], "title=x").status().as_u16(), 403);
    assert!(app.tasks.lock().is_empty());
}
```

Check: both tests pass, and the form adds tasks in a browser with JavaScript turned off. [`examples/tasks/tests.rt`](examples/tasks/tests.rt) has the tests of the finished app.

## 5. Updates without reloads

Load the runtime, then mark what should update in place. In `main`, before `axum::run`:

```rust
let mut assets = Assets::new("/assets");
assets.add_runtime();
let mut head = Html::new();
if let Some(tag) = assets.script("rattle.js") {
    head.append(&tag);
}
```

Keep `head` and an `Arc` of the assets in `App`, and append `head` in the page's `<head>`. Serve the files with `GET "/assets/{file}" public => asset`:

```rust
fn asset(State(app): State<App>, Path(file): Path<String>, headers: HeaderMap) -> Response {
    app.assets.respond(&file, &headers)
}
```

`assets.script` writes a module script tag with the file's hashed path and an `integrity` hash, so the browser runs only the bytes the server hashed. Assets are cached for a year, sent gzipped when that is smaller, and renamed when they change.

Give the form `("data-target", "#tasks"), ("data-swap", "outer")`. The runtime now submits it with `fetch` and replaces the `#tasks` section with the response. Answer the runtime with just the list, and a plain form with the redirect:

```rust
fn changed(app: &App, headers: &HeaderMap) -> Response {
    if is_fragment(headers) {
        Page(task_list(&app.tasks.lock())).into_response()
    } else {
        redirect("/")
    }
}
```

Take `headers: HeaderMap` in `add` and return `Ok(changed(&app, &headers))`. Do the same for the toggle form in `task_item`, with a `toggle` handler on `/tasks/{id}/toggle` that takes `Path(id): Path<usize>`. Anything else in the path is a `404`.

Put `("data-boost", "")` on `<body>` to make same-site links fetch the next page, swap the body, and prefetch on hover. [The reference](docs/reference.md#the-browser-runtime) lists every attribute.

Check: adding and toggling no longer reload the page, and they still work with JavaScript off.

## 6. Sign-in with sessions

A session holds one short value, such as a user name or id, in a signed cookie. The server stores nothing. Sessions are a library of their own, [rattle-session](https://github.com/jtrefry/rattle-session), so a site without sign-in does not carry them. Add it:

```sh
python3 libs/rattle-framework/scripts/app.py add session
```

```rust
use session::Sessions;
use axum::{with, Cookies, With};

// In main: the key is at least 32 secret bytes, from the environment.
let sessions = Sessions::new(key.as_bytes())?.cookie_name("tasks");

fn sign_in(State(app): State<App>, Form(form): Form<SignIn>) -> With<Response> {
    let name: String = form.name.trim().chars().take(40).collect();
    if name.is_empty() {
        return with(redirect("/"));
    }
    with(redirect("/")).cookie(app.sessions.start(&name))
}

fn home(State(app): State<App>, cookies: Cookies) -> Page {
    let name = app.sessions.read(&cookies); // None, or Some(name)
    // ...
}
```

Session cookies are `HttpOnly`, `Secure`, and `SameSite=Lax`, and expire in seven days unless `lifetime` says otherwise. A changed, foreign, or expired cookie reads as `None`. `.cookie(app.sessions.end())` signs out. Changing the key ends every session at once.

Never put the key in source code. The example reads `TASKS_SESSION_KEY` and refuses to start without it.

Check: `TASKS_SESSION_KEY=$(openssl rand -hex 32) bazel run //:tasks`, then sign in. Chrome and Firefox keep `Secure` cookies on `http://127.0.0.1`. Through a proxy, use HTTPS.

## 7. An island

Some parts need code in the browser. Write them as Web Components, served as assets:

```js
// assets/task-count.js
customElements.define("task-count", class extends HTMLElement {
  connectedCallback() {
    const { open, done } = JSON.parse(this.dataset.props);
    const meter = document.createElement("meter");
    meter.max = open + done;
    meter.value = done;
    this.replaceChildren(meter);
  }
});
```

The props are JSON, so add that library with `app.py add json`:

```rust
use json::ToJson;
use web::Islands;

#[derive(ToJson)]
struct Counts {
    open: usize,
    done: usize,
}

section.island("task-count", &counts, |fallback| {
    fallback.number(i64::try_from(done).unwrap_or(0)).text(" done");
});
```

Load the folder with `Assets::load_dir("/assets", FilePath::new("assets"))?`, and add `assets.script("task-count.js")` to `head`. The fallback shows until the script runs, or always without scripts. Components the runtime swaps in come to life on their own.

The CSP holds islands to two rules. Scripts load only from this origin, so vendor a component library into the assets folder. HTML goes in only through the runtime's policy, so build DOM with `createElement`, `textContent`, and `replaceChildren`, never `innerHTML`.

## 8. A typed client for a larger app

An app with a lot of code in the browser, such as a game or an editor, talks JSON. Describe each message once, as a Rattle type, and make the browser's half from it. [`examples/typed/main.rt`](examples/typed/main.rt) is the whole example, and the [Rattle Trail](https://github.com/jtrefry/rattle-trail) game is built this way.

**Say who is calling once.** Implement `Accounts` on the app's state. A handler that starts with `SignedIn` then never runs for anybody else:

```rust
use axum::{Cookies, HttpError, Json, State};
use json::{FromJson, Schema, ToJson};
use session::{Accounts, SignedIn};

impl Accounts for App {
    type Account = String;

    fn signed_in(&self, cookies: &Cookies) -> Result<String, HttpError> {
        self.sessions.read(cookies).ok_or_else(|| HttpError::unauthorized("Sign in first."))
    }
}
```

**Describe the messages with types.** A doc comment goes below the derive, and becomes the browser's comment:

```rust
#[derive(Clone, FromJson, ToJson, Schema)]
/// Something to do.
struct Task {
    title: String,
    /// When it was finished, if it was.
    done: Option<i64>,
}

fn add(
    SignedIn(name): SignedIn<String>,
    State(app): State<App>,
    Json(task): Json<Task>,
) -> Result<Json<Task>, HttpError> {
    // Keep it, or refuse with HttpError::conflict("That task is on the list.")
}

web::routes! { App {
    /// Whether the process answers
    GET "/health" public => health,
    /// Add a task
    POST "/tasks" => add,
} }
```

A route that does not say `public` needs a handler that starts with `SignedIn`, or the build fails: its arguments don't implement `StartsWithCaller`.

**Print the client, and commit it.** [rattle-typescript](https://github.com/jtrefry/rattle-typescript) writes it. Add it as you added sessions: `app.py add typescript`. In `main`, before the server listens:

```rust
if axum::argument(1).as_deref() == Some("typescript") {
    axum::print(&typescript::typescript(&axum::api::<App>()));
    return Ok(());
}
```

`./bazel-bin/typed typescript > src/api.ts` writes it. In TypeScript:

```ts
import { api } from "./api.ts";

const task = await api("POST /tasks", { title: "Water the ferns" });
```

Values for the path and the query of a route go last, as its `Path` and `Query` take them: `api("GET /lists/{list}/tasks", undefined, { path: { list: 3 }, query: { after: "b" } })`.

The compiler checks the route, its values, the body, and how the answer is used. The browser checks each answer when it arrives. A refusal is thrown as an `ApiError` with the server's own message, ready to show.

**Live messages** work the same way, with [rattle-websocket](https://github.com/jtrefry/rattle-websocket). A handler that takes `WebSocketUpgrade<ToServer, ToBrowser>`, where both are enums that derive `Schema`, has them checked on both sides. Call `connect("/ws", hear)` in the browser.

Check: write the client again in CI and run `git diff --exit-code src/api.ts`, then `tsc` with `strict`. A change to one side only now fails the build.

## 9. Run it in production

- **TLS.** Rattle has none yet. Put the app behind a proxy or load balancer that terminates HTTPS, such as Caddy, nginx, or a cloud load balancer, and bind the app to `127.0.0.1` or a private network.
- **Keys.** Give `TASKS_SESSION_KEY` from a secret store.
- **Restarts.** No code in the app panics, but running out of memory still ends the process. Run it under something that restarts it, such as systemd with `Restart=always` or a container platform.
- **Data.** The example keeps tasks in memory. For anything real, use [rattle-store](https://github.com/jtrefry/rattle-store), which keeps records in files or in PostgreSQL.

## Rules for agents

- Keep `#![never_panics]`. If a function will not prove, use the [fix table](docs/reference.md#apps-that-never-panic) rather than removing the mark.
- Never call `Html::trusted` on anything a user can influence.
- Take input through typed extractors (`Form`, `Json`, `Path`, `Query`), and answer with the error they give.
- Before you write a feature, look in [what the family can do](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md). Add a library for it if there is one.
- Take the caller from `SignedIn`, never from the body or the path. Mark a route `public` only when strangers may call it.
- Describe JSON with types that derive `Schema`, not with `Value`. Never edit the generated client, and never write `fetch` beside it.
- Every handler that changes state is a POST, PUT, or DELETE in `web::routes!`, never a GET.
- Check each step with the command it names before going on.
