# Build a task list with Rattle Web

This guide builds a task list with sign-in, one step at a time. It is written for people and for AI agents.

**How it works.** The app keeps its tasks in memory and builds the page on the server. When someone adds a task, the browser sends a form, the server checks it, and then sends the new list. This works without JavaScript. Later steps add faster updates, sign-in, and code that runs in the browser.

**Why it is in small steps.** Each step adds one idea and ends with a check, so you know that it works before you go on.

The finished app is in [`examples/tasks`](examples/tasks/main.rt). CI builds it on every change, so if this guide and the finished app disagree, the app is right. Please tell us about the difference.

| Step | What you add |
|---|---|
| [0](#0-set-up) | A new app |
| [1](#1-a-page) | A page and a test |
| [2](#2-code-that-never-panics) | A list item, and the proof that your code cannot crash |
| [3](#3-state-and-a-list) | A list of tasks |
| [4](#4-forms) | A form to add a task |
| [5](#5-updates-without-reloads) | Updates without reloading the page |
| [6](#6-sign-in-with-sessions) | Sign-in |
| [7](#7-code-that-runs-in-the-browser) | A small chart that runs in the browser |
| [8](#8-a-typescript-client-for-larger-apps) | A TypeScript client, for apps with a lot of browser code |
| [9](#9-run-it-in-production) | What you need in production |

## 0. Set up

You need x86-64 Linux, `git`, `python3`, and [Bazelisk](https://github.com/bazelbuild/bazelisk) installed as `bazel`. This creates a folder with a small site that already works, and downloads the compiler and the libraries:

```sh
git clone https://github.com/jtrefry/rattle-framework
python3 rattle-framework/scripts/app.py new tasks --web
cd tasks
bazel test //...
```

The first build takes 10 minutes or more, because it also checks the proofs of Rattle's own library. Later builds are much faster. [Start an app](https://github.com/jtrefry/rattle-framework/blob/main/docs/start.md) explains what is in the folder.

**Check:** the test passes.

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

And put its test in `src/tests.rt`. `axum::call` runs a request through the app without a network:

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

When you add a field to `App` in a later step, give it a value in the function `app()` too.

**`Html` builds the page, and `Page` sends it.** `Html` escapes all text and all attribute values. It also removes attributes that run scripts, such as `onclick`, and replaces unsafe links with `about:invalid`. The only way to add HTML that is not escaped is `Html::trusted`. When you review an app, search the code for that name. Never put anything from a request inside a `script` or `style` element, because escaping does not work there.

**`web::routes!` is the list of all routes.** The comment above a route says what it is for. The macro also adds two protections. Every response gets security headers, such as a strict Content Security Policy. And if a page on another website tries to submit a form to your app, it gets a `403` error, so your forms do not need hidden tokens.

Every route must be marked `public`, or its function must start with a signed-in user, which is part of step 8. Otherwise the app does not build.

**Check:** `bazel test //...` passes. Run `bazel run //:tasks` and then `curl -i http://127.0.0.1:3000/`. You see `200`, a `Content-Security-Policy` header, and the page.

## 2. Code that never panics

A panic is a crash caused by a coding mistake. In Rattle it stops the whole program, so one mistake in one handler would take the site down for everyone. With `#![never_panics]` at the top of the file, the compiler proves that this cannot happen anywhere in your app.

A component is a normal function that writes into a `&mut Html`:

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

If the build says "`task_item` has goals that its tactic doesn't prove", something on the line that it names could panic. [This table](docs/reference.md#apps-that-never-panic) lists the usual causes and what to write instead, such as `get` instead of an index.

**Check:** `bazel build //:tasks` passes. Then add `let _ = task.title.as_bytes()[999];` to `task_item`. The build fails. Remove the line again.

## 3. State and a list

Data that all requests share is in `App`. Each handler gets a copy of `App` through `State`, so put anything large in an `Arc`, and anything that changes in an `Arc<Mutex<...>>`. Use `axum::Mutex`, whose `lock()` cannot fail:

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

In `home`, add the list with `body.append(&task_list(&app.tasks.lock()))`.

This keeps the tasks in memory, so they are gone when the program stops. A real app would save them with [rattle-framework-store](https://github.com/jtrefry/rattle-framework-store), in files or in PostgreSQL.

## 4. Forms

Describe what the form sends with a struct that derives `FromForm`, and take it as a `Form` argument:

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

A field can be a `String`, a whole number, a `bool` (a checkbox), an `Option<T>` (which is `None` if the field is empty), or a `Vec<String>` (if the field can appear several times). If a field is missing or wrong, the visitor gets a `422` error that names it, such as `{"error":"title: missing field"}`, and your function does not run.

`redirect` sends the browser to another page of the same site.

Add the form to the page:

```rust
body.element("form", &[("method", "post"), ("action", "/tasks")], |form| {
    form.void("input", &[("name", "title"), ("placeholder", "New task"), ("required", "")]);
    form.element_text("button", &[], "Add");
});
```

Add the route to the table:

```rust
    /// Add a task
    POST "/tasks" public => add,
```

Test what a stranger could send, and not only what your form sends:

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

**Check:** both tests pass, and you can add tasks in a browser with JavaScript turned off. The tests of the finished app are in [`examples/tasks/tests.rt`](examples/tasks/tests.rt).

## 5. Updates without reloads

So far, every click loads the whole page again. The framework has a small script, `rattle.js`, that replaces only the part of the page that changed. You control it with attributes in your HTML, so you do not write any JavaScript yourself.

First load the script. In `main`, before `axum::run`:

```rust
let mut assets = Assets::new("/assets");
assets.add_runtime();
let mut head = Html::new();
if let Some(tag) = assets.script("rattle.js") {
    head.append(&tag);
}
```

Keep `head` and an `Arc` of the assets in `App`, and append `head` to the page's `<head>`. Then serve the files with the route `GET "/assets/{file}" public => asset`:

```rust
fn asset(State(app): State<App>, Path(file): Path<String>, headers: HeaderMap) -> Response {
    app.assets.respond(&file, &headers)
}
```

The browser keeps these files for a year. That is safe because the name of a file contains a hash of its content, so a changed file gets a new name. The script tag also contains a hash, and the browser refuses to run a file that does not match it.

Now give the form these attributes: `("data-target", "#tasks"), ("data-swap", "outer")`. The script then sends the form in the background and replaces the element `#tasks` with the answer.

The server has to answer the script with only the list, and a browser without JavaScript with a redirect:

```rust
fn changed(app: &App, headers: &HeaderMap) -> Response {
    if is_fragment(headers) {
        Page(task_list(&app.tasks.lock())).into_response()
    } else {
        redirect("/")
    }
}
```

Add the argument `headers: HeaderMap` to `add`, and return `Ok(changed(&app, &headers))`. Do the same for the button in `task_item`: write a function `toggle` for the path `/tasks/{id}/toggle`, with the argument `Path(id): Path<usize>`. If the path does not contain a number, the visitor gets a `404`.

You can also put `("data-boost", "")` on `<body>`. Links within your site then load faster, because only the content of the page is replaced. [The reference](docs/reference.md#the-browser-script) lists all the attributes.

**Check:** adding a task and marking it as done no longer reload the page. Both still work with JavaScript turned off.

## 6. Sign-in with sessions

A session remembers who is signed in. The server sends the browser a signed cookie that contains a short value, such as a user name. It cannot be changed without the server's key, so the server does not have to store anything.

Sessions are a separate library, [rattle-framework-session](https://github.com/jtrefry/rattle-framework-session). Add it:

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

- Scripts in the browser cannot read the cookie, and it expires after seven days. You can change that with `lifetime`.
- If a cookie was changed or has expired, `read` returns `None`.
- To sign someone out, send `.cookie(app.sessions.end())`.
- If you change the key, everyone is signed out.

Never write the key in your source code. The example reads it from the environment variable `TASKS_SESSION_KEY`, and does not start without it.

**Check:** run `TASKS_SESSION_KEY=$(openssl rand -hex 32) bazel run //:tasks` and sign in. This works on `http://127.0.0.1` in Chrome and Firefox. Everywhere else you need HTTPS, because the browser sends the cookie only over secure connections.

## 7. Code that runs in the browser

Sometimes you need real JavaScript, for example for a chart. Write it as a web component, which is a standard way to define your own HTML element. This is sometimes called an island, because it is a small interactive part in a page that is otherwise plain HTML.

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

The server sends the data for the component as JSON. Add the library for that with `app.py add json`:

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

Load the folder of scripts with `Assets::load_dir("/assets", FilePath::new("assets"))?`, and add `assets.script("task-count.js")` to `head`. Until the script runs, the browser shows the text from the last argument.

For security, the browser follows two rules in these pages:

- **Scripts must come from your own site.** If you use someone else's component, copy it into your assets folder.
- **Scripts cannot insert HTML text.** Use `createElement`, `textContent` and `replaceChildren` instead of `innerHTML`.

## 8. A TypeScript client for larger apps

An app with a lot of browser code, such as a game or an editor, usually exchanges JSON with the server. You can describe each message once, as a Rattle type, and generate the browser's half from it. Then the two can never disagree.

[`examples/typed`](examples/typed/main.rt) is a complete example. The game [Rattle Trail](https://github.com/jtrefry/rattle-trail) is built this way.

**First, say who is calling.** Implement `Accounts` for your app. A function that starts with `SignedIn` then runs only for people who are signed in:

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

**Then describe your messages.** Write the comment for a type below the `#[derive]` line. The comments are copied into the TypeScript file:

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

**Then generate the client.** Add the library with `app.py add typescript`. In `main`, before the server starts:

```rust
if axum::argument(1).as_deref() == Some("typescript") {
    axum::print(&typescript::typescript(&axum::api::<App>()));
    return Ok(());
}
```

Run `./bazel-bin/typed typescript > src/api.ts` and commit the file. Now you can call your server from TypeScript:

```ts
import { api } from "./api.ts";

const task = await api("POST /tasks", { title: "Water the ferns" });
```

If a route has values in its path or query, they come last: `api("GET /lists/{list}/tasks", undefined, { path: { list: 3 }, query: { after: "b" } })`.

TypeScript checks the route, its values, the body, and how you use the answer. In the browser, each answer is checked again when it arrives. If the server refuses a request, you get an `ApiError` with the server's message, which you can show to the user.

**Live messages** work in the same way, with [rattle-framework-websocket](https://github.com/jtrefry/rattle-framework-websocket). Describe both directions with enums that derive `Schema`, and take a `WebSocketUpgrade<ToServer, ToBrowser>` argument. In the browser, call `connect("/ws", hear)`.

**Check:** in CI, generate the client again and run `git diff --exit-code src/api.ts`. Then run `tsc` with `strict`. If someone changes only the server or only the browser code, the build now fails.

## 9. Run it in production

- **HTTPS:** Rattle does not support TLS yet. Put a proxy in front of your app, such as Caddy, nginx or a cloud load balancer. Let the app listen on `127.0.0.1` or on a private network only.
- **Keys:** read `TASKS_SESSION_KEY` from a secret store.
- **Restarts:** your code cannot panic, but the program still stops if it runs out of memory. Use something that restarts it, such as systemd with `Restart=always`, or a container platform.
- **Data:** save your data with [rattle-framework-store](https://github.com/jtrefry/rattle-framework-store). This example keeps it in memory.

## Rules for AI agents

- Keep `#![never_panics]`. If the compiler cannot prove a function, use [this table](docs/reference.md#apps-that-never-panic) to fix it.
- Never call `Html::trusted` with anything that a user can influence.
- Take data from requests with `Form`, `Json`, `Path` and `Query`.
- Before you write a feature, check [the list of features](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md). If there is a library for it, add that.
- Find out who is calling from `SignedIn`, never from the body or the path. Mark a route `public` only if strangers may use it.
- Describe JSON with your own types that derive `Schema`, not with `Value`. Never edit the generated client, and do not write your own `fetch` calls next to it.
- Use POST, PUT or DELETE for every route that changes something, never GET.
- Run the check of each step before you go on.
