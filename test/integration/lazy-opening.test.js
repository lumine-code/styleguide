const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Styleguide native opening", () => {
  let main, pack, views;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    if (lumine.packages.isPackageLoaded("styleguide"))
      await lumine.packages.unloadPackage("styleguide");
    pack = await lumine.packages.activatePackage("styleguide");
    main = pack.mainModule;
    views = [];
  });

  afterEach(async () => {
    for (const view of views) await view.destroy();
    await lumine.packages.unloadPackage("styleguide");
  });

  async function holdImport(t) {
    const module = await main.importViewRuntime();
    const { promise, resolve } = Promise.withResolvers();
    t.mock.method(main, "importViewRuntime", () => promise);
    return () => resolve(module);
  }

  async function openPopulatingView() {
    const view = await main.openStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    view.element.style.cssText = "position:fixed;top:10px;left:10px;width:760px;height:560px";
    globalThis.attachToDOM(view.element);
    const port = view.refs.content;
    await globalThis.waitForFrames(() => port.scrollHeight > port.clientHeight + 600);
    assert.ok(port.clientHeight > 0);
    assert.equal(port.getAttribute("aria-busy"), "true");
    return view;
  }

  it("sizes the new source editors before publishing the height of a section", async (t) => {
    const seen = new Set(),
      partial = [];
    const observer = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (
          !contentRect.width ||
          !contentRect.height ||
          target.hidden ||
          target.classList.contains("collapsed")
        )
          continue;
        for (const editor of target.querySelectorAll(".example-code lumine-text-editor")) {
          if (seen.has(editor) || !editor.clientWidth) continue;
          seen.add(editor);
          if (!editor.offsetHeight) partial.push(target.dataset.name);
        }
      }
    });
    t.after(() => observer.disconnect());
    const errors = [];
    const onError = ({ message }) => {
      if (/ResizeObserver/.test(message)) errors.push(message);
    };
    window.addEventListener("error", onError);
    t.after(() => window.removeEventListener("error", onError));
    const guide = await openPopulatingView();
    for (const section of guide.sections) observer.observe(section.element);
    await globalThis.waitForFrames(() => !guide.refs.content.hasAttribute("aria-busy"), {
      description: "the last sized gallery",
    });
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    assert.ok(seen.size > 25, "the size observer saw the real code examples");
    assert.deepEqual(partial, [], errors.length + " resize errors");
    assert.equal(errors.length, 0);
  });

  it("exposes the first section before mounting all examples and pauses on a covered tab", async () => {
    const view = await openPopulatingView();
    const port = view.refs.content;
    const count = () => port.querySelectorAll(".example-code lumine-text-editor").length;
    const initial = count();
    assert.deepEqual(view.serialize().collapsedSections, []);
    assert.ok(port.querySelector('[data-name="variables"] [data-var]'));
    port.scrollTop = 320;
    view.element.setAttribute("data-pane-layout-inactive", "");
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    assert.equal(count(), initial);
    view.element.removeAttribute("data-pane-layout-inactive");
    await globalThis.waitForFrames(() => !port.hasAttribute("aria-busy"));
    assert.ok(count() > initial);
    assert.equal(port.scrollTop, 320);
    assert.ok(view.sections.every((s) => !s.collapsed && !s.element.hidden));
    assert.deepEqual(view.serialize().collapsedSections, []);
  });

  it("keeps a user's collapse and cancels pending sections on destruction", async () => {
    const view = await openPopulatingView();
    await view.collapseAll();
    await new Promise(requestAnimationFrame);
    assert.ok(view.sections.every((s) => s.collapsed && !s.element.hidden));
    assert.equal(view.refs.content.hasAttribute("aria-busy"), false);
    assert.deepEqual(
      view.serialize().collapsedSections,
      view.sections.map((s) => s.name),
    );
    const next = await openPopulatingView();
    const sections = next.sections.slice();
    const before = sections.filter((s) => s.loaded).length;
    await next.destroy();
    await new Promise(requestAnimationFrame);
    assert.equal(sections.filter((s) => s.loaded).length, before);
  });

  for (const reverse of [false, true]) {
    it(`keeps an early End command${reverse ? " interruptible by a newer scroll" : " at the final section"}`, async () => {
      const view = await openPopulatingView();
      const port = view.refs.content;
      port.focus();
      await lumine.commands.dispatch(port, "core:move-to-bottom");
      assert.ok(port.scrollTop > 0);
      if (reverse) {
        port.scrollTop = 100;
        port.dispatchEvent(new Event("scroll"));
      }
      await globalThis.waitForFrames(() => !port.hasAttribute("aria-busy"));
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      if (reverse) assert.equal(port.scrollTop, 100);
      else assert.ok(Math.abs(port.scrollHeight - port.clientHeight - port.scrollTop) <= 1);
    });
  }

  it("keeps a temporary wheel edge independent of End in another view", async () => {
    const first = await openPopulatingView();
    const second = await openPopulatingView();
    const port = first.refs.content;
    port.scrollTop = port.scrollHeight;
    const earlierEdge = port.scrollTop;
    assert.ok(earlierEdge > 0);
    port.dispatchEvent(new Event("scroll"));
    await lumine.commands.dispatch(second.refs.content, "core:move-to-bottom");
    await globalThis.waitForFrames(() => !port.hasAttribute("aria-busy"));
    assert.ok(port.scrollHeight - port.clientHeight > earlierEdge);
    assert.equal(port.scrollTop, earlierEdge);
  });

  it("keeps sections collapsed individually while displaying subsequent examples", async () => {
    const view = await openPopulatingView();
    const first = view.refs.variables;
    await first.collapse();
    await globalThis.waitForFrames(() => !view.refs.content.hasAttribute("aria-busy"));
    assert.deepEqual(view.serialize().collapsedSections, ["variables"]);
    assert.ok(view.sections.every((s) => !s.element.hidden));
    assert.ok(view.refs.content.querySelector(".example-code lumine-text-editor"));
  });

  for (const collapse of [true, false]) {
    it(`${collapse ? "collapses" : "completes"} a partly loaded gallery without replacing its controls`, async () => {
      const view = await openPopulatingView();
      const section = view.sections.find((s) => s.name === "select-list");
      const examples = () => section.element.querySelectorAll(".example-code lumine-text-editor");
      await globalThis.waitForFrames(() => examples().length > 0);
      const first = examples()[0];
      const count = examples().length;
      assert.equal(section.element.hidden, false);
      assert.equal(section.collapsed, false);
      if (collapse) {
        await section.collapse();
        assert.deepEqual(view.serialize().collapsedSections, ["select-list"]);
        await globalThis.waitForFrames(() => !view.refs.content.hasAttribute("aria-busy"));
        assert.equal(section.collapsed, true);
        assert.equal(examples().length, count);
        await section.expand();
      } else {
        await view.expandAll();
      }
      assert.equal(view.refs.content.hasAttribute("aria-busy"), false);
      assert.ok(examples().length > count);
      assert.ok(examples()[0] === first, "the original example must remain mounted");
      assert.deepEqual(view.serialize().collapsedSections, []);
    });
  }

  it("retains a synchronous restoration factory", (t) => {
    t.mock.method(main, "importViewRuntime");
    const view = main.createStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    assert.equal(view.then, undefined);
    assert.equal(main.importViewRuntime.mock.callCount(), 0);
  });

  it("shares native loading across calls and keeps current CommonJS constructor identity", async (t) => {
    t.mock.method(main, "importViewRuntime");
    const [first, second] = await Promise.all([main.loadViewRuntime(), main.loadViewRuntime()]);
    assert.equal(first, second);
    assert.equal(main.importViewRuntime.mock.callCount(), 1);
    const view = await lumine.workspace.open("lumine://styleguide");
    views.push(view);
    const View = require(path.join(pack.path, "lib/styleguide-view.js"));
    assert.equal(view instanceof View, true);
  });

  it("does not construct a view after its pending opener is aborted", async (t) => {
    const release = await holdImport(t);
    const controller = new AbortController();
    t.mock.method(main, "createStyleguideView");
    const pending = main.openStyleguideView(
      { uri: "lumine://styleguide" },
      { signal: controller.signal },
    );
    controller.abort();
    release();
    assert.equal(await pending, undefined);
    assert.equal(main.createStyleguideView.mock.callCount(), 0);
  });

  it("does not create an old view after its package is reloaded", async (t) => {
    const release = await holdImport(t);
    const retired = main;
    t.mock.method(retired, "createStyleguideView");
    const pending = main.openStyleguideView({ uri: "lumine://styleguide" });
    await lumine.packages.unloadPackage("styleguide");
    main = (await lumine.packages.activatePackage("styleguide")).mainModule;
    release();
    assert.equal(await pending, undefined);
    assert.equal(retired.createStyleguideView.mock.callCount(), 0);
    const view = await main.openStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    assert.equal(view.destroyed, false);
  });

  it("opens before parsing finishes and highlights every example without scrolling", async (t) => {
    const { TextEditor } = require("lumine");
    for (const name of ["language-html", "language-javascript", "language-json", "language-css"]) {
      const grammar = await lumine.packages.activatePackage(name);
      await grammar.resourceLoadPromise;
    }
    const settlement = t.mock.method(TextEditor.prototype, "whenGrammarSettled");
    const view = await main.openStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    assert.equal(settlement.mock.callCount(), 0);
    view.element.style.cssText = "position:fixed;top:10px;left:10px;width:760px;height:560px";
    globalThis.attachToDOM(view.element);
    const port = view.refs.content;
    const selector = ".example-code lumine-text-editor";
    await conditionPromise(() => port.lastElementChild.querySelector(selector)?.offsetHeight > 0);
    const sources = [...port.querySelectorAll(selector)];
    assert.ok(sources.length > 20);
    assert.ok(sources.at(-1).getBoundingClientRect().top > port.getBoundingClientRect().bottom);
    const heights = sources.map((source) => {
      assert.ok(source.querySelector(".line:not(.dummy)"));
      assert.ok(source.querySelector(".line-number:not(.dummy)"));
      return source.offsetHeight;
    });
    await conditionPromise(
      () =>
        sources.every((source) =>
          source.querySelector('.line:not(.dummy) [class*="syntax--"] [class*="syntax--"]'),
        ),
      "the native grammars to paint all examples outside the viewport",
      15000,
    );
    assert.equal(port.scrollTop, 0);
    const painted = port.querySelectorAll(selector);
    for (const [index, source] of sources.entries()) {
      assert.equal(painted[index], source);
      assert.equal(source.offsetHeight, heights[index]);
      assert.ok(source.querySelector(".line-number:not(.dummy)"));
    }
  });

  it("prepares sources restored inside a collapsed section before opening it", async () => {
    const view = await main.openStyleguideView({
      uri: "lumine://styleguide",
      collapsedSections: ["variables", "icons", "progress"],
    });
    views.push(view);
    view.element.style.cssText = "position:fixed;top:10px;left:10px;width:760px;height:560px";
    globalThis.attachToDOM(view.element);
    const section = view.sections.find((item) => item.name === "progress");
    const selector = ".example-code lumine-text-editor";
    await conditionPromise(() => section.element.querySelector(selector), "the hidden example");
    const source = section.element.querySelector(selector);
    const editor = source.getModel();
    let highlighted = false;
    const subscription = editor.onDidChange((changes) => {
      if (changes[0]?.origin === "highlight") highlighted = true;
    });
    try {
      const grammar = await lumine.packages.activatePackage("language-html");
      await grammar.resourceLoadPromise;
      await conditionPromise(() => highlighted, "the hidden grammar to return colors", 10000);
      assert.equal(section.collapsed, true);
      assert.equal(source.offsetHeight, 0);
      assert.ok(editor.tokensForScreenRow(0).some((token) => token.scopes.length > 1));
      await section.expand();
      await waitForFrames(() => source.querySelector(".line-number:not(.dummy)"));
      assert.equal(section.element.querySelector(selector), source);
      assert.ok(source.querySelector(".line:not(.dummy) .syntax--tag"));
    } finally {
      subscription.dispose();
    }
  });

  it("allows the next opener to retry a failed import", async (t) => {
    t.mock.method(main, "importViewRuntime").mock.mockImplementationOnce(async () => {
      throw new Error("Held styleguide import failed");
    });
    await assert.rejects(
      main.openStyleguideView({ uri: "lumine://styleguide" }),
      (error) => error instanceof Error && error.message === "Held styleguide import failed",
    );
    views.push(await main.openStyleguideView({ uri: "lumine://styleguide" }));
    assert.equal(main.importViewRuntime.mock.callCount(), 2);
  });

  it("does not construct into a presentation window closed during import", async (t) => {
    const window = await lumine.workspace.openEditorWindow({ show: false });
    const release = await holdImport(t);
    t.mock.method(main, "createStyleguideView");
    const pending = main.openStyleguideView({ uri: "lumine://styleguide" }, { window });
    await lumine.workspace.discardEditorWindows();
    release();
    assert.equal(await pending, undefined);
    assert.equal(main.createStyleguideView.mock.callCount(), 0);
  });
});
