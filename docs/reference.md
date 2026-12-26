# Reference

Everything in the framework. If you are new here, start with the [README](../README.md), or build an app with the [guide](../GUIDE.md).

- [Routes](#routes)
- [Pages](#pages)
- [Forms and sessions](#forms-and-sessions)
- [Security headers](#security-headers)
- [CSS, images and scripts](#css-images-and-scripts)
- [The browser script](#the-browser-script)
- [Code that runs in the browser](#code-that-runs-in-the-browser)
- [Apps that never panic](#apps-that-never-panic)
- [Features in other libraries](#features-in-other-libraries)

## Routes

`web::routes!` lists the routes of your app. It does three things for you:

- It refuses requests from other websites that try to change something.
- It adds the security headers to every response.
- It checks that each route is marked `public`, or that its function starts with a caller such as `SignedIn`. If not, the app does not build.

To run your own check before every request, put it in a list in front of the routes: `routes! { App, [rate_limit::limit] { ... } }`.

The arguments and return values of the functions are described in [rattle-framework-axum](https://github.com/jtrefry/rattle-framework-axum#what-is-included).

## Pages

| Name | What it does |
|---|---|
| `Html` | Builds HTML with `element`, `element_text`, `text`, `number`, `void`, `append` and `doctype`. Everything is escaped. It comes from [rattle-framework-html](https://github.com/jtrefry/rattle-framework-html), which describes it in detail |
| `Html::trusted` | Adds HTML **without escaping it**. Use it only for HTML that you wrote yourself |
| `Page(html)` | Sends the HTML as a page |
| `HtmlStream` | Sends a page in parts. Take it as an argument, send the top of the page right away, and then each slow part when it is ready |
| `redirect(path)` | Sends the browser to another page of the same site |

A component is a function that writes into a `&mut Html`. The whole page is written into one piece of memory, which is fast.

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

## Forms and sessions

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

`Sessions` comes from [rattle-framework-session](https://github.com/jtrefry/rattle-framework-session). Keep its key out of your source code. If you change the key, everyone is signed out.

## Security headers

Every page gets these protections:

| Header | What it does |
|---|---|
| `Content-Security-Policy` | The browser loads scripts only from your own site, and does not run scripts that are written inside the page. With Trusted Types, scripts cannot insert HTML text either |
| `X-Content-Type-Options` | The browser does not guess the type of a file |
| `X-Frame-Options`, `frame-ancestors` | Other websites cannot show your page inside theirs |
| `Referrer-Policy` | Limits what other websites learn about the page that a visitor came from |
| `Cross-Origin-Opener-Policy` | Separates your page from other websites that open it |
| `Cache-Control` | The browser and proxies do not keep a copy of the page, because it may be personal |

To change a header for one page, use `with(page).header(name, value)`. To change it for the whole site, implement `Site::headers`. The default values are `PAGE_HEADERS` and `CONTENT_SECURITY_POLICY`.

## CSS, images and scripts

`Assets` serves your files. It reads and compresses them once, when the app starts, so that requests are fast. The name of each file contains a hash of its content. The browser can therefore keep the file for a year, and still gets the new version when it changes.

| Name | What it does |
|---|---|
| `Assets::load_dir` | Loads a folder |
| `Assets::load_live` | For your own computer: reads the files again on every request, so that you see changes right away |
| `Assets::new`, `add` | Adds files one at a time |
| `path(name)` | Returns the path of a file, with its hash |
| `script(name)` | Returns a script tag. It contains a hash, and the browser refuses to run a file that does not match it |
| `respond`, `respond_plain`, `get` | Answers a request for a file |
| `add_runtime` | Adds `rattle.js` |

## The browser script

`rattle.js` updates part of a page without reloading all of it. You control it with attributes in your HTML, so you do not have to write JavaScript. It is about 1.5 KB when compressed, and pages work without it.

| Attribute | What it does |
|---|---|
| `data-get="/url"`, `data-post="/url"` | When the element is clicked, loads the URL and puts the result into the page |
| `data-target="#id"` | Puts the result into that element. On a form, it also sends the form in the background |
| `data-swap="outer"` | Replaces the whole element, instead of only its content |
| `data-boost` | Links inside this element load faster, because only the content of the page is replaced. They are also loaded early, when the mouse is over them |
| `data-no-boost` | Turns `data-boost` off for part of the page |

- **On the server,** `is_fragment(&headers)` tells you whether the script is asking for part of a page. The same function can then answer both kinds of requests.
- **If a request fails,** the script raises a `rattle:error` event. If it was loading a page, the browser loads it in the normal way instead.
- **Only this script can insert HTML into the page.** The browser blocks all others.

`scripts/test_runtime.sh` tests the script. It needs Node 20 or newer.

## Code that runs in the browser

For anything that needs its own JavaScript, write a web component. The server puts it into the page with `page.island(name, &props, fallback)`, from the trait `web::Islands`. The component gets the props as JSON. Until its script runs, the browser shows the fallback.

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

- Scripts must come from your own site, so copy other people's components into your assets folder.
- Scripts cannot use `innerHTML`. Use `createElement`, `textContent` and `replaceChildren`.
- Components also work when `rattle.js` adds them to the page later.

## Apps that never panic

Put `#![never_panics]` at the top of your app's main file, and copy `proofs/Lib.antt` from this repo into the app's `proofs` folder. Apps that were created with the script already have both.

If something could panic, the build fails with "`task` has goals that its tactic doesn't prove", and names the line. These are the usual causes:

| Cause | Use instead |
|---|---|
| `items[i]`, `&text[a..b]` | `items.get(i)`, `text.get(a..b)`, `split_at_checked` |
| `a + b`, `a - b`, `a * b` | `saturating_add`, `checked_sub`, `checked_mul` |
| `a / b`, `a % b`, where `b` is not a constant | `checked_div`, `checked_rem` |
| `unwrap`, `expect` | `?`, `unwrap_or`, `match`, `let else` |
| `Mutex`, `thread::spawn`, `println!`, `eprintln!`, `Instant`, `HashMap` | `axum::Mutex`, `axum::spawn`, `axum::print`, `axum::log`, `axum::Moment`, `axum::Dict` |

Most other code needs no changes, including loops, `push`, `clone`, `format!`, and iterators such as `filter` and `count`.

## Features in other libraries

Your app contains only the libraries that you add.

| You need | Library |
|---|---|
| Signed-in users | [rattle-framework-session](https://github.com/jtrefry/rattle-framework-session) |
| Sign-in with a fingerprint, a face scan or a security key | [rattle-framework-passkey](https://github.com/jtrefry/rattle-framework-passkey) |
| Live messages | [rattle-framework-websocket](https://github.com/jtrefry/rattle-framework-websocket) |
| A TypeScript client for your own routes | [rattle-framework-typescript](https://github.com/jtrefry/rattle-framework-typescript) |
| A limit on how many requests someone can make | [rattle-framework-rate-limit](https://github.com/jtrefry/rattle-framework-rate-limit) |

[All features](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md) are listed in rattle-framework.
