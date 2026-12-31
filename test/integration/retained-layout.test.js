const { beforeEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe("Styleguide tab changes", () => {
  let host, other, pane, view, root, port;

  beforeEach(async () => {
    host = lumine.workspace.getElement();
    host.style.cssText = "position:fixed;left:0;top:0;width:820px;height:560px";
    globalThis.attachToDOM(host);
    await lumine.packages.activatePackage("language-text");
    await lumine.packages.activatePackage("styleguide");
    other = await lumine.workspace.open();
    view = await lumine.workspace.open("lumine://styleguide");
    pane = lumine.workspace.paneForItem(view);
    root = view.element;
    port = view.refs.content;
    await globalThis.conditionPromise(
      () => port.querySelector('[data-name="variables"] [data-var="text-color"] .is-value'),
      "the theme values to be visible",
    );
    await globalThis.waitForFrames(() => !port.hasAttribute("aria-busy"));
  });

  it("keeps the first returning frame aligned with the same live examples", async () => {
    const grammar = await lumine.packages.activatePackage("language-html");
    await grammar.resourceLoadPromise;
    const source = port.querySelector('[data-name="inputs"] .example-code lumine-text-editor');
    const model = source.getModel();
    assert.ok(source.closest('section[data-scrollbar-layout="gutter"]'));
    assert.equal(source.getComponent().getScrollbarLayout(), "gutter");
    assert.equal(port.hasAttribute("data-scrollbar-layout"), false);
    const input = port.querySelector("textarea.input-textarea");
    const top = () => source.getBoundingClientRect().top - port.getBoundingClientRect().top;
    await globalThis.conditionPromise(
      () => source.querySelector(".line:not(.dummy) .syntax--tag"),
      "the example to receive its syntax",
      10000,
    );
    input.value = "edited example";
    input.setSelectionRange(2, 5);
    model.setSelectedBufferRange(
      [
        [0, 1],
        [0, 6],
      ],
      { autoscroll: false },
    );
    assert.equal(model.getSelectedText(), "input");
    port.scrollTop += top() - 48;
    await globalThis.waitForFrames(() => source.isVisible());
    const offset = port.scrollTop;
    const height = port.scrollHeight;
    const position = top();
    const box = root.clientHeight;
    assert.ok(offset > 0 && box > 0);
    root.focus();
    assert.ok(document.activeElement === port);

    pane.activateItem(other);
    await globalThis.waitForFrames(() => !source.isVisible());
    assert.equal(getComputedStyle(root).contentVisibility, "hidden");
    assert.equal(root.clientHeight, box);
    assert.equal(input.checkVisibility(), false);
    assert.ok(!document.elementsFromPoint(200, 150).some((node) => root.contains(node)));
    const focused = document.activeElement;
    root.focus();
    input.focus();
    assert.ok(document.activeElement === focused && !root.contains(focused));

    pane.activateItem(view);
    await frame();
    assert.equal(port.scrollTop, offset);
    assert.equal(port.scrollHeight, height);
    assert.equal(top(), position);
    assert.ok(source.querySelector(".line:not(.dummy) .syntax--tag"));
    assert.ok(source.querySelector(".line-number:not(.dummy)"));
    await globalThis.waitForFrames(() => source.isVisible());
    assert.ok(root.contains(source) && source.getModel() === model && root.contains(input));
    assert.equal(model.getSelectedText(), "input");
    assert.equal(input.value, "edited example");
    assert.equal(input.selectionStart, 2);
    assert.equal(input.selectionEnd, 5);
    assert.equal(port.scrollTop, offset);
    assert.equal(top(), position);
    root.focus();
    lumine.commands.dispatch(port, "core:move-to-top");
    assert.equal(port.scrollTop, 0);
  });

  it("receives syntax delivered to an example while the whole tab is hidden", async () => {
    const source = port.querySelector('[data-name="progress"] .example-code lumine-text-editor');
    const model = source.getModel();
    assert.equal(model.getGrammar().scopeName, "text.plain");
    pane.activateItem(other);
    await frame();
    const grammar = await lumine.packages.activatePackage("language-html");
    await grammar.resourceLoadPromise;
    await globalThis.conditionPromise(
      () => model.tokensForScreenRow(0).some((token) => token.scopes.length > 1),
      "the background source to receive its HTML grammar",
      10000,
    );
    assert.equal(source.isVisible(), false);
    pane.activateItem(view);
    port.scrollTop += source.getBoundingClientRect().top - port.getBoundingClientRect().top;
    await globalThis.waitForFrames(() => source.isVisible());
    assert.ok(source.getModel() === model);
    assert.ok(source.querySelector(".line:not(.dummy) .syntax--tag"));
    assert.ok(source.querySelector(".line-number:not(.dummy)"));
  });

  it("resolves pending theme changes once on return after a hidden resize", async (t) => {
    const label = port.querySelector('[data-var="text-color"] .is-value');
    const update = t.mock.method(view, "updateResolvedValues");
    const width = port.clientWidth;
    view.scheduleResolvedValues();
    pane.activateItem(other);
    await frame();
    port.dispatchEvent(new Event("scroll"));
    assert.ok(!port.querySelector("[data-scroll-preview]"));
    host.style.width = "520px";
    root.style.setProperty("--text-color", "rgb(11, 33, 55)");
    view.scheduleResolvedValues();
    view.scheduleResolvedValues();
    await frame();
    assert.equal(update.mock.callCount(), 0);
    assert.equal(view.resolvedValuesFrame.pending, false);
    pane.activateItem(view);
    await frame();
    assert.equal(label.textContent, "rgb(11, 33, 55)");
    assert.ok(port.clientWidth > 0 && port.clientWidth < width);
    assert.equal(update.mock.callCount(), 1);
    assert.equal(view.connectionObserver, null);
    pane.activateItem(other);
    view.scheduleResolvedValues();
    await pane.destroyItem(view, true);
    assert.equal(view.connectionObserver, null);
    await frame();
    assert.equal(update.mock.callCount(), 1);
  });
});
