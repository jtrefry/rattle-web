// Copyright 2026 James Trefry
// SPDX-License-Identifier: MIT
//
// Tests the browser runtime in jsdom. Run through scripts/test_runtime.sh.

import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

// jsdom cannot follow links, which is what links the runtime leaves alone
// should do, so drop its "not implemented" reports.
const quiet = new VirtualConsole();
quiet.sendTo(console, { omitJSDOMErrors: true });
quiet.on("jsdomError", (error) => {
  if (!String(error.message).startsWith("Not implemented")) console.error(error);
});

const source = readFileSync(new URL("../src/runtime.rt", import.meta.url), "utf8");
const runtime = source.slice(source.indexOf('r#"') + 3, source.indexOf('"#;'));

let failures = 0;
async function test(name, body) {
  try {
    await body();
    console.log("ok      " + name);
  } catch (error) {
    failures += 1;
    console.log("FAILED  " + name + ": " + error.message);
  }
}
const check = (condition, message) => {
  if (!condition) throw new Error(message);
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function browser(body, routes, { trusted = false } = {}) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head><title>One</title></head>${body}</html>`, {
    url: "https://app.test/start",
    runScripts: "outside-only",
    virtualConsole: quiet,
  });
  const { window } = dom;
  const calls = [];
  window.scrollTo = () => {};
  window.fetch = async (url, init) => {
    const href = new URL(url, window.location.href).href;
    calls.push({ url: href, init });
    const route = routes[new URL(href).pathname] || ["text/plain", "missing"];
    return new Response(route[1], { headers: { "content-type": route[0] } });
  };
  const created = [];
  if (trusted) {
    window.trustedTypes = {
      createPolicy: (name, rules) => ({ createHTML: (text) => (created.push(name), rules.createHTML(text)) }),
    };
  }
  window.eval(runtime);
  const click = (selector, options = {}) =>
    window.document
      .querySelector(selector)
      .dispatchEvent(new window.MouseEvent("click", Object.assign({ bubbles: true, cancelable: true, button: 0 }, options)));
  return { window, document: window.document, calls, created, click };
}

const html = "text/html; charset=utf-8";

await test("data-get swaps the target's content", async () => {
  const page = browser('<body><button data-get="/count" data-target="#out">go</button><div id="out">old</div></body>', {
    "/count": [html, "<b>3</b>"],
  });
  page.click("button");
  await settle();
  check(page.document.querySelector("#out").innerHTML === "<b>3</b>", page.document.body.innerHTML);
  check(page.calls[0].init.headers["X-Rattle"] === "1", "fragment header");
  check(!page.document.querySelector("button").hasAttribute("aria-busy"), "busy cleared");
});

await test("data-swap outer replaces the target", async () => {
  const page = browser('<body><li id="t1" data-post="/tasks/1/done" data-swap="outer">open</li></body>', {
    "/tasks/1/done": [html, '<li id="t1" class="done">done</li>'],
  });
  page.click("#t1");
  await settle();
  check(page.document.querySelector("#t1").className === "done", page.document.body.innerHTML);
  check(page.calls[0].init.method === "POST", "method");
});

await test("forms with data-target post URL-encoded fields", async () => {
  const page = browser(
    '<body><form method="post" action="/tasks" data-target="#list"><input name="title" value="Ship it &amp; more"><button>Add</button></form><ul id="list"></ul></body>',
    { "/tasks": [html, "<li>Ship it</li>"] },
  );
  page.document.querySelector("form").dispatchEvent(new page.window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  check(page.document.querySelector("#list").innerHTML === "<li>Ship it</li>", "swapped");
  check(String(page.calls[0].init.body) === "title=Ship+it+%26+more", String(page.calls[0].init.body));
});

await test("boosted links swap the body, title, and history", async () => {
  const page = browser('<body data-boost><a href="/next">next</a></body>', {
    "/next": [html, "<html><head><title>Two</title></head><body data-boost><p id=two>two</p></body></html>"],
  });
  page.click("a");
  await settle();
  check(page.document.title === "Two", page.document.title);
  check(page.document.querySelector("#two"), "new body");
  check(page.window.location.pathname === "/next", page.window.location.href);
  check(page.calls[0].init.headers["X-Rattle"] === "page", "page header");
});

await test("links that must not be boosted are left alone", async () => {
  const page = browser(
    '<body data-boost><a id=ext href="https://other.test/x">x</a><a id=blank href="/n" target="_blank">n</a><a id=dl href="/f" download>f</a><div data-no-boost><a id=no href="/n">n</a></div><a id=mod href="/n">n</a></body>',
    {},
  );
  for (const id of ["#ext", "#blank", "#dl", "#no"]) {
    page.click(id);
  }
  page.click("#mod", { ctrlKey: true });
  await settle();
  check(page.calls.length === 0, JSON.stringify(page.calls.map((call) => call.url)));
});

await test("hover prefetches once and the click reuses it", async () => {
  const page = browser('<body data-boost><a href="/next">next</a></body>', {
    "/next": [html, "<html><head><title>Two</title></head><body></body></html>"],
  });
  const link = page.document.querySelector("a");
  link.dispatchEvent(new page.window.Event("pointerover", { bubbles: true }));
  link.dispatchEvent(new page.window.Event("pointerover", { bubbles: true }));
  page.click("a");
  await settle();
  check(page.calls.length === 1, String(page.calls.length));
  check(page.document.title === "Two", page.document.title);
});

await test("HTML goes through the Trusted Types policy", async () => {
  const page = browser('<body><button data-get="/x" data-target="#out">go</button><div id="out"></div></body>', { "/x": [html, "<i>x</i>"] }, { trusted: true });
  page.click("button");
  await settle();
  check(page.created.length === 1 && page.created[0] === "rattle", JSON.stringify(page.created));
});

await test("a failed fragment raises rattle:error and leaves the page", async () => {
  const page = browser('<body><button data-get="/json" data-target="#out">go</button><div id="out">kept</div></body>', {
    "/json": ["application/json", "{}"],
  });
  let errors = 0;
  page.document.addEventListener("rattle:error", () => (errors += 1));
  page.click("button");
  await settle();
  check(errors === 1, "event");
  check(page.document.querySelector("#out").textContent === "kept", "unchanged");
});

await test("a missing or invalid target raises rattle:error", async () => {
  const page = browser('<body><button id=a data-get="/x" data-target="#gone">a</button><button id=b data-get="/x" data-target="[">b</button></body>', {
    "/x": [html, "x"],
  });
  let errors = 0;
  page.document.addEventListener("rattle:error", () => (errors += 1));
  page.click("#a");
  page.click("#b");
  await settle();
  check(errors === 2, String(errors));
});

await test("islands swapped in by the runtime come to life", async () => {
  const page = browser('<body><button data-get="/panel" data-target="#out">go</button><div id="out"></div></body>', {
    "/panel": [html, '<task-count data-props="{&quot;open&quot;:3}"><p>3 open</p></task-count>'],
  });
  page.window.eval(`customElements.define("task-count", class extends HTMLElement {
    connectedCallback() {
      const props = JSON.parse(this.dataset.props);
      const button = document.createElement("button");
      button.textContent = props.open + " open, show";
      this.replaceChildren(button);
    }
  });`);
  page.click("button");
  await settle();
  check(page.document.querySelector("task-count button").textContent === "3 open, show", page.document.body.innerHTML);
});

console.log(failures === 0 ? "all runtime tests passed" : failures + " failed");
process.exit(failures === 0 ? 0 : 1);
