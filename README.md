<p align="center">
  <img src="docs/brand/banner.jpg" width="100%" alt="Rattle Web: Your AI writes the web app. The compiler checks its work. The picture is of Auroraborn, a green rattlesnake under the northern lights.">
</p>

<h1 align="center">Rattle Web</h1>

<p align="center">
  <b>Your AI writes the web app. The compiler checks its work.</b><br>
  An open source web framework for <a href="https://github.com/anthropics/rattle">Rattle</a>, designed for building with AI coding agents.
</p>

<p align="center">
  <a href="#the-design">The design</a> · <a href="#a-complete-app">A complete app</a> · <a href="#start-your-own">Start your own</a> · <a href="GUIDE.md">Guide</a> · <a href="docs/reference.md">Reference</a> · <a href="llms.txt">For AI agents</a> · <a href="https://rattletrail.com"><b>Play the showcase</b></a>
</p>

---

## The design

Rattle Web is a framework for websites and web apps. Your server builds each page as HTML and sends it to the browser. You write one function for each page, and list all the routes in one table. Pages work without JavaScript, and you can add it where you need it.

It is written in [Rattle](https://github.com/anthropics/rattle), Anthropic's research language. Rattle looks like Rust, and its compiler can prove things about your code.

## Why it is built this way

AI can write a web app in minutes. Then someone has to read all of it to find the one route that does not check who is calling, or the one line that can crash the server. People miss those things.

This framework lets the compiler and the framework itself take care of them:

- **Every route needs a signed-in user,** unless you mark it `public`. If you forget, the app does not build.
- **Your code cannot panic.** A panic is a crash caused by a coding mistake, such as an index that is out of range. With `#![never_panics]` at the top of your app, the compiler proves that this cannot happen, or it does not build the app.
- **Text is always escaped.** A visitor cannot put their own HTML or scripts into your pages.

When the build fails, your agent reads the error, fixes the code, and tries again. You can spend your review on what the app does.

Building a JSON API for other programs? Use [rattle-framework-api](https://github.com/jtrefry/rattle-framework-api). Both frameworks use the same small libraries, and one app can use both.

## A complete app

This app has one page, which greets the visitor by name.

```rust
#![dialect(Rust)]
#![never_panics]

use std::net::SocketAddr;
use std::process::ExitCode;

use axum::{Path, ServeConfig};
use web::{Html, Page, Site};

#[derive(Clone)]
struct App {}

impl Site for App {}

web::routes! { App {
    /// Greet somebody by name
    GET "/hello/{name}" public => hello,
} }

fn hello(Path(name): Path<String>) -> Page {
    let mut page = Html::new();
    page.doctype().element("html", &[("lang", "en")], |html| {
        html.element("head", &[], |head| {
            head.element_text("title", &[], "Hello");
        });
        html.element("body", &[], |body| {
            body.element_text("h1", &[], &format!("Hello, {name}!"));
        });
    });
    Page(page)
}

fn main() -> ExitCode {
    let address = SocketAddr::from(([127, 0, 0, 1], 3000));
    axum::exit(axum::run(App {}, address, ServeConfig::new()))
}
```

CI builds this program on every change. If you open `/hello/<script>`, you see the text `<script>`, and no script runs. The page also has security headers, and the server has a log, size limits, timeouts and a clean shutdown.

If you remove the word `public`, the app no longer builds, because `hello` does not check who is calling. The error mentions `StartsWithCaller`.

## What the framework takes care of

| Easy to forget | What happens here |
|---|---|
| Checking who is calling | The app does not build, unless the route is marked `public` |
| Code that can crash, such as an index out of range | The app does not build |
| A route that can never run, because an earlier one matches first | The app does not build |
| Escaping what a user typed | It is always escaped, unless you call `Html::trusted` |
| Blocking forms on other websites that submit to yours (CSRF) | They get `403`. You do not need to add tokens to your forms |
| Security headers | They are on every page, including a strict Content Security Policy |
| Safe cookies | Session cookies are signed, expire, and cannot be read by scripts |
| Keeping the browser code up to date with the server | A TypeScript client can be generated from your routes |

## What is included

- **Pages** that are sent all at once, or in parts so that the first part shows sooner
- **Updates without reloading the page,** by adding attributes to your HTML. The script for this is about 1.5 KB, and pages work without it
- **Forms, cookies and JSON,** checked against your types
- **Interactive parts** for anything that needs its own JavaScript, as standard web components
- **CSS, images and scripts,** compressed once and cached by the browser

Everything else is a separate library, so your app contains only what it uses:

| You need | Add |
|---|---|
| Signed-in users | [rattle-framework-session](https://github.com/jtrefry/rattle-framework-session) |
| Sign-in with a fingerprint, a face scan or a security key | [rattle-framework-passkey](https://github.com/jtrefry/rattle-framework-passkey) |
| Live updates | [rattle-framework-websocket](https://github.com/jtrefry/rattle-framework-websocket) |
| A TypeScript client for your own routes | [rattle-framework-typescript](https://github.com/jtrefry/rattle-framework-typescript) |
| A limit on how many requests someone can make | [rattle-framework-rate-limit](https://github.com/jtrefry/rattle-framework-rate-limit) |
| Saving data | [rattle-framework-store](https://github.com/jtrefry/rattle-framework-store) |
| File uploads | [rattle-framework-upload](https://github.com/jtrefry/rattle-framework-upload) |
| Email | [rattle-framework-email](https://github.com/jtrefry/rattle-framework-email) |

[All features](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md) are listed in rattle-framework.

## Start your own

You need x86-64 Linux, `git`, `python3`, and [Bazelisk](https://github.com/bazelbuild/bazelisk) installed as `bazel`. This creates a small site that already works, with tests:

```sh
git clone https://github.com/jtrefry/rattle-framework
python3 rattle-framework/scripts/app.py new my-app --web
cd my-app && bazel test //...
```

The first build takes 10 minutes or more, because it also checks the proofs of Rattle's own library. Later builds are much faster.

Then follow [the guide](GUIDE.md), which builds a task list with sign-in step by step. [Start an app](https://github.com/jtrefry/rattle-framework/blob/main/docs/start.md) explains how to add libraries.

### Let an AI agent build it

Give this to Claude Code, Cursor, or another coding agent on the same machine:

```text
Build me [your idea] with Rattle Web, on this x86-64 Linux machine. First read
https://raw.githubusercontent.com/jtrefry/rattle-framework-web/main/llms.txt and the
guide that it links to, and start the app with the script named there. Keep
#![never_panics] at the top. When the build refuses something, fix the code,
and never remove the check. Mark a route `public` only if a stranger should be
able to call it, and list those routes for me at the end.
```

## Run the example above

Put the compiler and the libraries next to each other in one folder:

```sh
mkdir rattle-dev && cd rattle-dev
git clone https://github.com/anthropics/rattle
git -C rattle checkout 3237c1496bb7566637d2bacf51c67d8c984d4e56
for name in base html http json crypto axum gzip session typescript web; do git clone https://github.com/jtrefry/rattle-framework-$name; done

# Download the compiler, so that you do not have to build it
mkdir -p rattle/rattle/build
curl -fsSL -o rattle/rattle/build/rattle https://github.com/jtrefry/rattle-framework-api/releases/download/rattle-3237c14/rattle
echo "f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0  rattle/rattle/build/rattle" | sha256sum -c
chmod +x rattle/rattle/build/rattle
```

Then run the example, and open <http://127.0.0.1:3000/hello/you>:

```sh
cd rattle-framework-web && bazel run //:hello
```

## See it in a real game

[![A hiker on a forest path at a coiled golden rattlesnake, with a red ring that shows how far it can bite.](https://raw.githubusercontent.com/jtrefry/rattle-trail/main/docs/images/trail.jpg)](https://rattletrail.com)

**[Play Rattle Trail now](https://rattletrail.com)**, free in your browser. It is a multiplayer 3D game that was written by AI with this framework and [rattle-framework-api](https://github.com/jtrefry/rattle-framework-api), and [its code](https://github.com/jtrefry/rattle-trail) is open.

- Players sign in with passkeys and share a live world over WebSockets.
- Both of its servers are proven never to panic. When we turned the proof on for the whole game, only 13 functions had to be changed.
- The game server is a single program of 2.9 MB.
- In a test with 60 automated players, half of all moves appeared on the player's own screen within 0.4 ms, not counting the network.

## Before you use it in production

- **Rattle is a research preview.** Anthropic says that it has not been security audited and should not be used in production. The same is true of this framework. Use it to learn and to build prototypes.
- **Know what the proof covers.** The compiler proves that your code is memory safe and can never panic. It does not prove that the code does the right thing. Escaping and sessions, for example, are tested, not proven. [Rattle's threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) explains what the proofs assume.
- **You decide who may see what.** The framework makes sure that you know who is calling. Whether that person may see a certain record is a rule that you have to write and review.
- **There is no TLS.** Put a proxy such as Caddy in front of your app to get HTTPS.
- **Running out of memory** still stops the program, so use something that restarts it.
- **The server runs on x86-64 Linux only.**

## More

- [Guide](GUIDE.md): build a task list with sign-in
- [Reference](docs/reference.md): everything in the framework
- [rattle-framework](https://github.com/jtrefry/rattle-framework): [the goals](https://github.com/jtrefry/rattle-framework/blob/main/docs/goals.md), [how the libraries fit together](https://github.com/jtrefry/rattle-framework/blob/main/docs/dependencies.md), and [every feature you can use today](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md)
- [AGENTS.md](AGENTS.md): how to work on the framework itself. Run the tests with `bazel test //...` and `scripts/test_runtime.sh`

The snake at the top is Auroraborn, one of the rare ones to be found in [Rattle Trail](https://github.com/jtrefry/rattle-trail).

If you like the idea of a compiler that checks your AI's work, a star helps other people find it.

MIT License. See [LICENSE](LICENSE). An independent project, not affiliated with Anthropic.
