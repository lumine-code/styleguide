const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Styleguide code blocks", () => {
  let CodeBlock;
  let blocks;

  function createBlock(props = {}) {
    const block = new CodeBlock({
      cssClass: "example-html",
      code: "<div>Hello</div>",
      grammarScopeName: "text.html.basic",
      ...props,
    });
    blocks.push(block);
    return block;
  }

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    CodeBlock = require("../../lib/code-block");
    blocks = [];
  });

  afterEach(() => {
    for (const block of blocks) block.destroy();
  });

  it("prepares one source per idle turn and pauses for scrolling, detach and destruction", async (t) => {
    const pending = new Map();
    let next = 0;
    t.mock.method(window, "requestIdleCallback", (callback) => {
      pending.set(++next, callback);
      return next;
    });
    t.mock.method(window, "cancelIdleCallback", (id) => pending.delete(id));
    const block = createBlock();
    const source = block.editor.getElement();
    const prepare = t.mock.fn();
    source.prepareOffscreenLines = prepare;
    const host = document.createElement("div");
    host.className = "styleguide-sections";
    globalThis.attachToDOM(host);
    host.appendChild(block.element);
    const first = block.preparation.idle.id;
    assert.ok(pending.has(first));
    const stale = pending.get(first);
    assert.equal(prepare.mock.callCount(), 0);
    block.element.remove();
    assert.equal(pending.has(first), false);
    host.appendChild(block.element);
    const second = block.preparation.idle.id;
    stale();
    assert.equal(block.preparation.idle.id, second);
    assert.equal(prepare.mock.callCount(), 0);
    const other = createBlock();
    other.editor.getElement().prepareOffscreenLines = prepare;
    host.appendChild(other.element);
    assert.equal(other.preparation, block.preparation);
    const paused = pending.get(second);
    host.dispatchEvent(new Event("scroll"));
    assert.equal(pending.has(second), false);
    paused();
    assert.equal(prepare.mock.callCount(), 0);
    await conditionPromise(() => block.preparation.idle != null);
    const resumed = block.preparation.idle.id;
    pending.get(resumed)();
    pending.delete(resumed);
    assert.equal(prepare.mock.callCount(), 1);
    const last = other.preparation.idle.id;
    const late = pending.get(last);
    other.destroy();
    assert.equal(pending.has(last), false);
    late();
    assert.equal(prepare.mock.callCount(), 1);
  });

  it("assigns an already available grammar synchronously", async (t) => {
    await lumine.packages.activatePackage("language-html");
    const subscribe = t.mock.method(lumine.grammars, "onDidAddGrammar");
    const block = createBlock();

    assert.equal(block.editor.getGrammar().scopeName, "text.html.basic");
    assert.equal(block.editor.getText(), "<div>Hello</div>");
    assert.equal(block.editor.isReadOnly(), true);
    assert.equal(subscribe.mock.callCount(), 0);
  });

  it("wraps source to the available width without changing it or displaying invisibles", async () => {
    lumine.config.set("editor.softWrap", false);
    lumine.config.set("editor.softWrapMinColumn", 120);
    lumine.config.set("editor.softWrapMaxColumn", 20);
    lumine.config.set("editor.showInvisibles", true);
    const code = `  <div>${"long example content ".repeat(16)}</div>\n`;
    const block = createBlock({ cssClass: "example-code", grammarScopeName: "text.plain", code });
    // Supply substitutions so a stray showInvisibles setting would be visible.
    block.editor.update({ invisibles: { space: "·", eol: "¶" } });
    const container = document.createElement("div");
    container.style.cssText = "width: 640px; min-height: 120px;";
    container.appendChild(block.element);
    globalThis.attachToDOM(container);
    const element = block.editor.getElement();
    const component = element.getComponent();

    await conditionPromise(
      () =>
        component.visible &&
        component.hasInitialMeasurements &&
        element.getBoundingClientRect().height > 0 &&
        block.editor.getScreenLineCount() > block.editor.getLineCount(),
      "the code block to wrap and size itself",
    );
    const wideLineCount = block.editor.getScreenLineCount();
    const wideHeight = element.getBoundingClientRect().height;
    const wideWidth = component.getScrollContainerClientWidth();

    assert.ok(block.editor.lineTextForScreenRow(0).length > 20);
    assert.equal(block.editor.showInvisibles, false);
    assert.equal(element.querySelector(".invisible-character"), null);
    assert.ok(container.scrollWidth <= container.clientWidth);
    assert.equal(component.canScrollHorizontally(), false);

    container.style.width = "260px";
    await conditionPromise(() => {
      // CI may delay ResizeObserver delivery; request the same measurement a
      // real resize performs while preserving the renderer's wrapping path.
      component.didResize();
      return (
        component.getScrollContainerClientWidth() < wideWidth &&
        block.editor.getScreenLineCount() > wideLineCount &&
        element.getBoundingClientRect().height > wideHeight
      );
    }, "the narrower code block to reflow and grow in height");

    assert.equal(block.editor.getText(), code);
    assert.equal(block.editor.getAutoHeight(), true);
    assert.ok(element.getBoundingClientRect().height > 0);
    assert.ok(element.getScrollWidth() <= element.getWidth());
    assert.ok(container.scrollWidth <= container.clientWidth);
    assert.equal(component.canScrollHorizontally(), false);
    assert.equal(element.querySelector(".invisible-character"), null);
  });

  it("keeps another block's grammar wait alive when one block is destroyed", async () => {
    const discarded = createBlock();
    const live = createBlock();
    assert.equal(live.editor.getGrammar().scopeName, "text.plain");

    discarded.destroy();
    await lumine.packages.activatePackage("language-html");

    assert.equal(discarded.editor.isDestroyed(), true);
    assert.equal(live.editor.getGrammar().scopeName, "text.html.basic");
    assert.equal(live.grammarSubscription, null);
  });

  it("updates the example's text and classes and waits only for its latest grammar", async (t) => {
    const block = createBlock({ grammarScopeName: "source.js" });
    const previousWait = block.grammarSubscription;
    const dispose = t.mock.method(previousWait, "dispose");

    block.update({
      cssClass: "example-code highlighted",
      code: "<p>Changed</p>",
      grammarScopeName: "text.html.basic",
    });
    assert.equal(block.editor.getText(), "<p>Changed</p>");
    assert.equal(block.element.className, "example-code highlighted");
    assert.equal(dispose.mock.callCount(), 1);

    await lumine.packages.activatePackage("language-javascript");
    assert.equal(block.editor.getGrammar().scopeName, "text.plain");
    await lumine.packages.activatePackage("language-html");
    assert.equal(block.editor.getGrammar().scopeName, "text.html.basic");
  });

  it("returns to plain text when the example no longer requests a grammar", async () => {
    await lumine.packages.activatePackage("language-html");
    const block = createBlock();

    block.update({ cssClass: "example-text", code: "Plain text", grammarScopeName: null });

    assert.equal(block.editor.getGrammar().scopeName, "text.plain");
    assert.equal(block.grammarSubscription, null);
  });

  it("waits again after a previously requested grammar is unloaded", async () => {
    const first = createBlock();
    await lumine.packages.activatePackage("language-html");
    assert.equal(first.editor.getGrammar().scopeName, "text.html.basic");
    first.destroy();
    await lumine.packages.deactivatePackage("language-html");

    const second = createBlock();
    assert.equal(second.editor.getGrammar().scopeName, "text.plain");
    await lumine.packages.activatePackage("language-html");

    assert.equal(second.editor.getGrammar().scopeName, "text.html.basic");
  });

  it("destroys its editor and cancels pending grammar work idempotently", (t) => {
    const subscribe = t.mock.method(lumine.grammars, "onDidAddGrammar");
    const block = createBlock({ grammarScopeName: "source.styleguide-missing" });
    const buffer = block.editor.getBuffer();
    const callback = subscribe.mock.calls.at(-1).arguments[0];
    const dispose = t.mock.method(block.grammarSubscription, "dispose");
    const destroyEditor = t.mock.method(block.editor, "destroy");
    const assign = t.mock.method(lumine.grammars, "assignLanguageMode");
    globalThis.attachToDOM(block.element);

    block.destroy();
    block.destroy();
    callback({ scopeName: "source.styleguide-missing" });
    block.update({ code: "Discarded", grammarScopeName: "text.plain" });

    assert.equal(dispose.mock.callCount(), 1);
    assert.equal(destroyEditor.mock.callCount(), 1);
    assert.equal(buffer.isDestroyed(), true);
    assert.equal(lumine.grammars.grammarScoresByBuffer.has(buffer), false);
    assert.equal(block.element.isConnected, false);
    assert.equal(assign.mock.callCount(), 0);
  });

  it("cancels its grammar wait when its editor is destroyed directly", (t) => {
    const block = createBlock({ grammarScopeName: "source.styleguide-missing" });
    const dispose = t.mock.method(block.grammarSubscription, "dispose");

    block.editor.destroy();

    assert.equal(block.destroyed, true);
    assert.equal(dispose.mock.callCount(), 1);
    assert.equal(block.grammarSubscription, null);
  });
});
