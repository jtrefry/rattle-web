# Build a task list with Rattle Web

This guide builds [`examples/tasks/main.rt`](examples/tasks/main.rt), a task list with sign-in, one step at a time. Each step names what it adds and what to check. The finished file is in the repo and CI builds it, so when this guide and the file disagree, trust the file and report the difference.

It is written for people and AI agents alike. Every step ends in a command whose output tells you whether the step worked.

## 0. Set up

Rattle builds on x86-64 Linux. Clone the compiler and the libraries side by side:

```
rattle/            the compiler, built as its README says
rattle-http/
rattle-json/
rattle-crypto/
rattle-axum/
rattle-gzip/
rattle-web/
my-app/            your app
```

`my-app/MODULE.bazel` declares each library as `rattle-web/MODULE.bazel` does: a `bazel_dep` and a `local_path_override` with a relative path such as `../rattle-web`. Add `rattle_web` the same way. Rattle has no crate registry, so pin each clone to a release tag or commit.

`my-app/BUILD.bazel`:

```python
load("@rattle//bazel:rules.bzl", "rattle_binary")

rattle_binary(
    name = "tasks",
    root = "src/main.rt",
    srcs = ["src/main.rt"],
    deps = [
        "@rattle//library/std",
        "@rattle_axum//:axum",
        "@rattle_http//:http",
        "@rattle_json//:json",
        "@rattle_web//:web",
    ],
)
```

Check: `bazel build //:tasks` reaches the compiler, and fails only because `src/main.rt` does not exist yet.

## 1. A page

```rust
#![dialect(Rust)]

use std::net::TcpListener;
use axum::State;
use web::Html;

#[derive(Clone)]
struct App {}

fn home(State(_app): State<App>) -> Html {
    let mut page = Html::new();
    page.doctype().element("html", &[("lang", "en")], |html| {
        html.element("head", &[], |head| {
            head.element_text("title", &[], "Tasks");
        });
        html.element("body", &[], |body| {
            body.element_text("h1", &[], "Tasks");
        });
    });
    page
}

fn main() {
    let router = web::router(App {}).get("/", home);
    let listener = TcpListener::bind("127.0.0.1:3000").unwrap();
    axum::serve(listener, router).unwrap();
}
```

`Html` escapes every text and attribute value, drops `on*` attributes, and turns `javascript:` and other unsafe URLs into `about:invalid`. There is no way to write raw markup except `Html::trusted`, so a search for `trusted` finds every place that needs review. Returning `Html` sends the page with the security headers: a strict Content Security Policy, `nosniff`, `X-Frame-Options: DENY`, and others.

`web::router` is `axum::Router::from_state` with `require_same_origin` on, which refuses cross-site posts with `403`. That is the CSRF protection, so forms need no hidden tokens.

Check: `bazel run //:tasks`, then `curl -i http://127.0.0.1:3000/` shows `200`, the `Content-Security-Policy` header, and the page.

## 2. Components that never panic

A panic in Rattle aborts the whole process, so one bad handler takes the server down for every user. Write components as plain functions marked `#[never_panics]`, and the compiler proves they cannot panic:

```rust
#[derive(Clone)]
struct Task {
    title: String,
    done: bool,
}

#[never_panics]
fn task_item(list: &mut Html, id: usize, task: &Task) {
    let id = i64::try_from(id).unwrap_or(i64::MAX);
    let mut toggle = String::from("/tasks/");
    toggle.push_str(Html::new().number(id).as_str());
    toggle.push_str("/toggle");
    list.element("li", &[("class", if task.done { "done" } else { "open" })], |item| {
        item.element_text("span", &[], &task.title);
        item.element("form", &[("method", "post"), ("action", toggle.as_str())], |form| {
            form.element_text("button", &[], if task.done { "Reopen" } else { "Done" });
        });
    });
}
```

If the build says "`task_item` has goals that proofs/ doesn't answer", something in it could panic. The README's table "Handlers that never panic" lists the usual causes and what to write instead: `get` for indexing, `saturating_add` for `+`, `Html::number` for `format!`.

Mark what you can. Code that locks a `Mutex` or formats with `format!` cannot be marked yet, so keep it small and in the handler, and keep rendering in marked components.

Check: `bazel build //:tasks` passes. Then add `let _ = task.title.as_bytes()[999];` to `task_item` and see the build refuse it. Take it out again.

## 3. State and a list

Shared state goes in the `App` the router holds. Handlers get a clone through `State`, so wrap anything mutable in `Arc<Mutex<...>>`:

```rust
#[derive(Clone)]
struct App {
    tasks: Arc<Mutex<Vec<Task>>>,
}

fn tasks(app: &App) -> Vec<Task> {
    match app.tasks.lock() {
        Ok(tasks) => tasks.clone(),
        Err(poisoned) => poisoned.into_inner().clone(),
    }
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

In `home`, add the list with `body.append(&task_list(&tasks(&app)))`. A real app keeps its data in a database; `rattle-postgres` has a client, and `rattle-tiny-api` shows a store behind a trait.

## 4. Forms

Derive `FromForm` for what a form sends, and take it with the `Form` extractor:

```rust
use axum::{Form, FromForm, IntoResponse};
use axum::http::{Response, StatusCode};
use web::redirect;

#[derive(FromForm)]
struct NewTask {
    title: String,
}

fn add(State(app): State<App>, Form(new): Form<NewTask>) -> Response {
    let title = new.title.trim();
    if title.is_empty() || title.len() > 200 {
        return (StatusCode::UNPROCESSABLE_ENTITY, "a title is 1 to 200 characters").into_response();
    }
    if let Ok(mut tasks) = app.tasks.lock() {
        tasks.push(Task { title: title.to_string(), done: false });
    }
    redirect("/")
}
```

Fields can be `String`, integers, `bool` (a checkbox: present means checked), `Option<T>` (absent or blank is `None`), and `Vec<String>` (every value). A missing, repeated, or malformed field answers `422` and names the field, such as `{"error":"title: missing field"}`. A body that is not a form answers `415`. `redirect` answers `303 See Other`, and only to a path on this site.

Add the form to the page and the route to the router:

```rust
body.element("form", &[("method", "post"), ("action", "/tasks")], |form| {
    form.void("input", &[("name", "title"), ("placeholder", "New task"), ("required", "")]);
    form.element_text("button", &[], "Add");
});
```

```rust
let router = web::router(app).get("/", home).post("/tasks", add);
```

Check: the form adds tasks in a browser with JavaScript turned off. `curl -X POST -H 'Origin: https://evil.test' -d title=x http://127.0.0.1:3000/tasks` answers `403`.

## 5. Updates without reloads

Load the runtime, then mark what should update in place. In `main`, before building the router:

```rust
let mut assets = Assets::new("/assets");
assets.add_runtime();
let mut head = Html::new();
if let Some(tag) = assets.script("rattle.js") {
    head.append(&tag);
}
```

Keep `head` in `App` and append it in the page's `<head>`. Serve the assets with `let router = assets.route(router);`. `assets.script` writes a module script tag with the file's hashed path and an `integrity` hash, so the browser runs only the bytes the server hashed. Assets are cached for a year, sent gzipped when that is smaller, and renamed when they change.

Give the form `("data-target", "#tasks"), ("data-swap", "outer")`. The runtime now submits it with `fetch` and replaces the `#tasks` section with the response. Answer the runtime with just the list, and a plain form with the redirect:

```rust
fn changed(app: &App, headers: &HeaderMap) -> Response {
    if is_fragment(headers) {
        task_list(&tasks(app)).into_response()
    } else {
        redirect("/")
    }
}
```

Take `headers: HeaderMap` in `add` and return `changed(&app, &headers)`. Do the same for the toggle form in `task_item`, with a `toggle` handler on `/tasks/{id}/toggle` that takes `Path(id): Path<String>` and parses it with `id.parse::<usize>()`.

Put `("data-boost", "")` on `<body>` to make same-site links fetch the next page, swap the body, and prefetch on hover. The README lists every attribute.

Check: adding and toggling no longer reload the page, and they still work with JavaScript off.

## 6. Sign-in with sessions

A session holds one short value, such as a user name or id, in a signed cookie. The server stores nothing.

```rust
use web::Sessions;
use axum::Cookies;

// In main: the key is at least 32 secret bytes, from the environment.
let sessions = Sessions::new(key.as_bytes())?.cookie_name("tasks");

fn sign_in(State(app): State<App>, Form(form): Form<SignIn>) -> Response {
    let mut response = redirect("/");
    let name: String = form.name.trim().chars().take(40).collect();
    if !name.is_empty() {
        app.sessions.start(&mut response, &name);
    }
    response
}

fn home(State(app): State<App>, cookies: Cookies) -> Html {
    let name = app.sessions.read(&cookies); // None, or Some(name)
    // ...
}
```

Session cookies are `HttpOnly`, `Secure`, and `SameSite=Lax`, and expire in seven days unless `lifetime` says otherwise. A changed, foreign, or expired cookie reads as `None`. `sessions.end(&mut response)` signs out. Changing the key ends every session at once.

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

```rust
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

## 8. Run it in production

- **TLS.** Rattle has none yet. Put the app behind a proxy or load balancer that terminates HTTPS, such as Caddy, nginx, or a cloud load balancer, and bind the app to `127.0.0.1` or a private network.
- **Keys.** Give `TASKS_SESSION_KEY` from a secret store.
- **Restarts.** A panic in unmarked code still stops the process. Run it under something that restarts it, such as systemd with `Restart=always` or a container platform.
- **Data.** The example keeps tasks in memory. Use a database for anything real.

## Rules for agents

- Keep rendering in `#[never_panics]` components. If one will not prove, use the fix table in the README rather than removing the mark.
- Never call `Html::trusted` on anything a user can influence.
- Take input through typed extractors (`Form`, `Json`, `Path`, `Query`), and answer with the error they give.
- Every handler that changes state is a POST, PUT, or DELETE behind `web::router`, never a GET.
- Check each step with the command it names before going on.
