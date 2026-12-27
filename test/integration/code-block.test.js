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

  function attachExamples(t, grammarScopeName = "text.plain") {
    const styles = lumine.themes.requireStylesheet(require.resolve("../../styles/styleguide.css"));
    t.after(() => styles.dispose());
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
        code: ('<div class="example">sample(' + index + ")</div>\n").repeat(12),
        grammarScopeName,
      });
      row.appendChild(pane);
      pane.appendChild(block.element);
      port.appendChild(row);
      return block;
    });
    return { host, port, examples };
  }

  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const firstLine = (el) => el.querySelector(".line:not(.dummy)");
  const firstNumber = (el) => el.querySelector(".line-number:not(.dummy)");

  it("renders real lines and their numbers together before an offscreen example enters view", async (t) => {
    const { host, port, examples } = attachExamples(t);
    host.style.display = "flex";
    await frame();
    await frame();
    const before = port.scrollHeight;
    for (const index of [6, 2, 7, 0]) {
      const block = examples[index];
      const source = block.editor.getElement();
      assert.equal(block.element.firstElementChild, source);
      assert.equal(getComputedStyle(source).clipPath, "none");
      const line = firstLine(source);
      const number = firstNumber(source);
      assert.ok(line?.textContent.includes("sample(" + index + ")"));
      assert.equal(number?.textContent.trim(), "1");
      port.scrollTop += source.getBoundingClientRect().top - port.getBoundingClientRect().top;
      await frame();
      assert.equal(block.editor.getElement(), source);
      assert.ok(firstLine(source)?.textContent.includes("sample(" + index + ")"));
      assert.equal(firstNumber(source)?.textContent.trim(), "1");
      assert.equal(port.scrollHeight, before);
    }
  });

  it("keeps the editor's syntax and selection while the guide is moving", async (t) => {
    const grammar = await lumine.packages.activatePackage("language-html");
    await grammar.resourceLoadPromise;
    const { host, port, examples } = attachExamples(t, "text.html.basic");
    host.style.display = "flex";
    const block = examples[6];
    const source = block.editor.getElement();
    const token = () =>
      source.querySelector('.line:not(.dummy) [class*="syntax--"] [class*="syntax--"]');
    // Keep scrolling while the language is loading. Waiting for the native
    // parser is allowed, but an idle callback must never gate the example.
    let raf;
    const move = () => {
      port.scrollTop = port.scrollTop === 0 ? 1 : 0;
      raf = requestAnimationFrame(move);
    };
    move();
    try {
      await conditionPromise(
        token,
        "the native editor to highlight the offscreen HTML source",
        10000,
      );
    } finally {
      cancelAnimationFrame(raf);
    }
    const before = source.offsetHeight;
    port.scrollTop += source.getBoundingClientRect().top - port.getBoundingClientRect().top;
    await frame();
    assert.ok(token());
    assert.equal(firstNumber(source).textContent.trim(), "1");
    assert.equal(source.offsetHeight, before);
    source.focus({ preventScroll: true });
    block.editor.setSelectedBufferRange(
      [
        [0, 1],
        [0, 4],
      ],
      { autoscroll: false },
    );
    port.scrollTop += 24;
    await frame();
    assert.equal(block.editor.getSelectedText(), "div");
    assert.equal(block.editor.isReadOnly(), true);
    assert.ok(source.contains(document.activeElement));
    assert.ok(token());
  });

  it("finishes every row when a grammar loads after an example leaves the screen", async (t) => {
    const { host, port, examples } = attachExamples(t, "text.html.basic");
    const { source, editor } = examples[0];
    assert.equal(editor.getGrammar().scopeName, "text.plain");
    host.style.display = "flex";
    await conditionPromise(() => source.isVisible(), "the first example to enter the viewport");
    port.scrollTop = port.scrollHeight;
    await conditionPromise(() => !source.isVisible(), "the first example to leave the viewport");
    const grammar = await lumine.packages.activatePackage("language-html");
    await grammar.resourceLoadPromise;
    await conditionPromise(
      () => source.querySelectorAll(".line:not(.dummy) .syntax--tag").length >= 12,
      "the first example to be highlighted through its last row without scrolling back",
      10000,
    );
    assert.equal(source.isVisible(), false);
    const lines = [...source.querySelectorAll(".line:not(.dummy)")].filter((line) =>
      line.textContent.includes("sample("),
    );
    assert.equal(lines.length, 12);
    for (const line of lines) assert.ok(line.querySelector(".syntax--tag"));
  });

  it("releases pending layout observation on detach and destruction", async (t) => {
    const { host, port, examples } = attachExamples(t);
    const block = examples[2];
    const prepare = t.mock.method(block.source, "prepareOffscreenLines");
    const first = block.sizeObserver;
    const stop = t.mock.method(first, "disconnect");
    block.element.remove();
    assert.equal(stop.mock.callCount(), 1);
    assert.equal(block.sizeObserver, null);
    port.appendChild(block.element);
    assert.notEqual(block.sizeObserver, first);
    const last = t.mock.method(block.sizeObserver, "disconnect");
    block.destroy();
    host.style.display = "flex";
    await frame();
    await frame();
    assert.equal(last.mock.callCount(), 1);
    assert.equal(prepare.mock.callCount(), 0);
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
