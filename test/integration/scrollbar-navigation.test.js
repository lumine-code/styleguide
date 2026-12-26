const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Styleguide scrollbar navigation", () => {
  let view, bind;

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    const main = (await lumine.packages.activatePackage("styleguide")).mainModule;
    bind = t.mock.method(lumine.scrollbars, "bindNavigation");
    view = main.createStyleguideView({ uri: "lumine://styleguide" });
    globalThis.attachToDOM(view.element);
  });

  afterEach(async () => view.destroy());

  it("routes root focus and navigation to the sections while leaving controls native", (t) => {
    const content = view.element.querySelector(".styleguide-sections");
    assert.deepEqual(
      bind.mock.calls.map((call) => call.arguments),
      [[content]],
    );
    assert.equal(content.tabIndex, -1);
    const focus = t.mock.method(content, "focus", () => {});
    view.element.dispatchEvent(new FocusEvent("focus"));
    assert.deepEqual(
      focus.mock.calls.map((call) => call.arguments),
      [[{ preventScroll: true }]],
    );
    const reveal = t.mock.method(lumine.scrollbars, "reveal", () => {});
    lumine.commands.dispatch(content, "core:page-down");
    assert.deepEqual(
      reveal.mock.calls.map((call) => call.arguments),
      [[content]],
    );
    reveal.mock.resetCalls();
    lumine.commands.dispatch(view.element.querySelector("button"), "core:page-down");
    assert.equal(reveal.mock.callCount(), 0);
  });

  it("removes the navigation owner and root focus handoff on destruction", async (t) => {
    const content = view.refs.content;
    const binding = bind.mock.calls.at(-1).result;
    const focus = t.mock.method(content, "focus", () => {});
    await view.destroy();
    assert.equal(binding.disposed, true);
    view.element.dispatchEvent(new FocusEvent("focus"));
    assert.equal(focus.mock.callCount(), 0);
  });
});
