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
    host.style.cssText = "position:fixed;top:10px;left:10px;width:460px;height:340px;overflow:auto";
    globalThis.attachToDOM(host);
    host.appendChild(block.element);
    await conditionPromise(() => block.preparation.idle != null);
    const first = block.preparation.idle.id;
    assert.ok(pending.has(first));
    const stale = pending.get(first);
    assert.equal(prepare.mock.callCount(), 0);
    block.element.remove();
    assert.equal(pending.has(first), false);
    host.appendChild(block.element);
    await conditionPromise(() => block.preparation.idle != null);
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
    await conditionPromise(() => other.preparation.idle != null);
    const last = other.preparation.idle.id;
    const late = pending.get(last);
    other.destroy();
    assert.equal(pending.has(last), false);
    late();
    assert.equal(prepare.mock.callCount(), 1);
  });

  function attachPendingExamples(t) {
    const styles = lumine.themes.requireStylesheet(require.resolve("../../styles/styleguide.css"));
    t.after(() => styles.dispose());
    const callbacks = new Map();
    let next = 0;
    t.mock.method(window, "requestIdleCallback", (callback) => {
      callbacks.set(++next, callback);
      return next;
    });
    t.mock.method(window, "cancelIdleCallback", (id) => callbacks.delete(id));
    const host = document.createElement("div");
    host.className = "styleguide";
    host.style.cssText = "position:fixed;top:10px;left:10px;width:780px;height:140px;display:none";
    const port = document.createElement("div");
    port.className = "styleguide-sections";
    host.appendChild(port);
    globalThis.attachToDOM(host);
    const examples = Array.from({ length: 8 }, (_, index) => {
      const row = document.createElement("div");
      row.className = "example";
      const pane = document.createElement("div");
      pane.className = "example-code";
      const block = createBlock({
        code: "sample(" + index + ")\n" + "wrapped source ".repeat(80),
        grammarScopeName: "text.plain",
      });
      row.appendChild(pane);
      pane.appendChild(block.element);
      port.appendChild(row);
      return block;
    });
    host.style.display = "flex";
    return { port, examples, callbacks };
  }

  it("keeps source readable during a jump and prepares the visible destination first", async (t) => {
    const { port, examples, callbacks } = attachPendingExamples(t);
    const target = examples[5];
    await conditionPromise(() => target.element.offsetHeight > port.clientHeight);
    await new Promise(requestAnimationFrame);
    const before = port.scrollHeight;
    port.scrollTop +=
      target.element.getBoundingClientRect().top - port.getBoundingClientRect().top + 15;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    assert.equal(target.source.isVisible(), false);
    assert.equal(target.source.querySelector(".line:not(.dummy)"), null);
    assert.ok(getComputedStyle(target.element, "::after").content.includes("sample(5)"));
    const queue = target.preparation;
    await conditionPromise(() => queue.idle != null);
    callbacks.get(queue.idle.id)();
    assert.equal(target.element.hasAttribute("data-source-preview"), false);
    assert.ok(target.source.querySelector(".line:not(.dummy)").textContent.includes("sample(5)"));
    assert.equal(port.scrollHeight, before);
    assert.ok(examples[1].element.hasAttribute("data-source-preview"));
    assert.ok(examples[6].element.hasAttribute("data-source-preview"));
  });

  it("reveals updated source immediately on a press or keyboard focus", async (t) => {
    const { port, examples } = attachPendingExamples(t);
    const target = examples[2];
    target.update({
      cssClass: "example-html",
      code: "<button>Current</button>\n".repeat(12),
      grammarScopeName: "text.plain",
    });
    await conditionPromise(() => target.element.offsetHeight > port.clientHeight);
    assert.equal(target.element.querySelector("button"), null);
    assert.equal(target.element.dataset.sourcePreview, target.editor.getText());
    const height = target.element.offsetHeight;
    target.element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    assert.ok(target.element.hasAttribute("data-source-preview"));
    const down = t.mock.fn((event) => event.stopPropagation());
    target.source.addEventListener("mousedown", down, { capture: true, once: true });
    const hit = t.mock.method(document, "elementFromPoint", () =>
      target.source.querySelector(".line:not(.dummy)"),
    );
    const press = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 86,
      clientY: 20,
    });
    target.element.dispatchEvent(press);
    hit.mock.restore();
    assert.ok(press.defaultPrevented);
    assert.equal(down.mock.callCount(), 1);
    assert.equal(down.mock.calls[0].arguments[0].clientX, 86);
    assert.ok(target.source.contains(document.activeElement));
    assert.equal(target.element.hasAttribute("data-source-preview"), false);
    assert.ok(target.source.querySelector(".line:not(.dummy)").textContent.includes("Current"));
    assert.equal(target.element.offsetHeight, height);
    const other = examples[4];
    other.source.focus({ preventScroll: true });
    await conditionPromise(
      () => other.element.matches(":focus-within") || other.source.contains(document.activeElement),
    );
    assert.equal(other.element.hasAttribute("data-source-preview"), false);
    assert.ok(other.source.querySelector(".line:not(.dummy)"));
    assert.equal(target.editor.isReadOnly(), true);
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
