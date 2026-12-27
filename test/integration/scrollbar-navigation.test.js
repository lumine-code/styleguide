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
    assert.deepEqual(globalThis.callArgs(bind), [[content, { wheel: true }]]);
    assert.equal(content.tabIndex, -1);
    assert.equal(content.getAttribute("data-scroll-hover-scope"), "local");
    const focus = t.mock.method(content, "focus", () => {});
    view.element.dispatchEvent(new FocusEvent("focus"));
    assert.deepEqual(globalThis.callArgs(focus), [[{ preventScroll: true }]]);
    const reveal = t.mock.method(lumine.scrollbars, "reveal", () => {});
    lumine.commands.dispatch(content, "core:page-down");
    assert.deepEqual(globalThis.callArgs(reveal), [[content]]);
    reveal.mock.resetCalls();
    lumine.commands.dispatch(view.element.querySelector("button"), "core:page-down");
    assert.equal(reveal.mock.callCount(), 0);
  });

  it("smooths wheel input across the sections and hands empty previews to the same owner", async () => {
    view.element.style.cssText = "width:760px;height:400px";
    const content = view.refs.content;
    await conditionPromise(() =>
      content.querySelector(".example-rendered")?.classList.contains("lumine-scrollport"),
    );
    const previews = [...content.querySelectorAll(".example-rendered")];
    assert.ok(previews.length > 1);
    assert.ok(previews.every((element) => element.hasAttribute("data-scroll-wheel")));
    const preview = previews.find((element) => element.scrollHeight === element.clientHeight);
    assert.ok(preview);
    const navigation = bind.mock.calls[0].result;
    const wheel = (element, options = {}) => {
      const event = new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: 100,
        ...options,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    content.scrollTop = 0;
    assert.equal(wheel(preview), true);
    assert.equal(wheel(content.querySelector(".section-heading")), true);
    await navigation.finished;
    assert.ok(Math.abs(content.scrollTop - 200) <= 1);
    assert.equal(wheel(preview, { ctrlKey: true }), false);
    assert.equal(wheel(preview, { cancelable: false }), false);
  });

  it("gives a scrolling example priority until its edge and leaves text fields native", async () => {
    view.element.style.cssText = "width:760px;height:400px";
    const content = view.refs.content;
    await conditionPromise(() => content.querySelector(".example-rendered.lumine-scrollport"));
    const preview = content.querySelector(".example-rendered.lumine-scrollport");
    preview.style.height = "100px";
    const inner = document.createElement("div");
    inner.style.height = "400px";
    const input = document.createElement("textarea");
    inner.appendChild(input);
    preview.appendChild(inner);
    await conditionPromise(() => preview.scrollHeight > preview.clientHeight);
    const wheel = (target) => {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 12 });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    content.scrollTop = 0;
    assert.equal(wheel(input), false);
    assert.equal(wheel(inner), true);
    await conditionPromise(
      () => preview.scrollTop === 12,
      "the preview to publish its wheel frame",
    );
    assert.equal(preview.scrollTop, 12);
    assert.equal(content.scrollTop, 0);
    preview.scrollTop = preview.scrollHeight;
    assert.equal(wheel(inner), true);
    await bind.mock.calls[0].result.finished;
    assert.equal(content.scrollTop, 12);
  });

  it("only defers offscreen paint and restores the native examples on input or at rest", async () => {
    view.element.style.cssText = "width:760px;height:420px";
    const port = view.refs.content;
    await conditionPromise(
      () =>
        port.querySelector("textarea.input-textarea")?.offsetHeight > 0 &&
        port.querySelector("lumine-panel.modal")?.offsetHeight > 0,
    );
    const input = port.querySelector("textarea.input-textarea");
    const modal = port.querySelector("lumine-panel.modal");
    input.value = "original";
    const initialHeight = port.scrollHeight;
    const resize = getComputedStyle(input).resize;
    port.scrollTop = 0;
    port.dispatchEvent(new Event("scroll"));
    assert.ok(input.hasAttribute("data-scroll-preview"));
    assert.ok(modal.hasAttribute("data-scroll-preview"));
    assert.equal(getComputedStyle(input).resize, resize);
    assert.equal(port.scrollHeight, initialHeight);
    input.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    assert.equal(port.querySelector("[data-scroll-preview]"), null);
    port.scrollTop += input.getBoundingClientRect().top - port.getBoundingClientRect().top - 30;
    port.dispatchEvent(new Event("scroll"));
    assert.ok(input.hasAttribute("data-scroll-preview"));
    await conditionPromise(() => !port.querySelector("[data-scroll-preview]"));
    port.scrollTop += 5;
    port.dispatchEvent(new Event("scroll"));
    assert.ok(input.hasAttribute("data-scroll-preview"));
    input.focus({ preventScroll: true });
    assert.equal(input.hasAttribute("data-scroll-preview"), false);
    port.scrollTop += 5;
    port.dispatchEvent(new Event("scroll"));
    assert.equal(input.hasAttribute("data-scroll-preview"), false);
    assert.ok(modal.hasAttribute("data-scroll-preview"));
    await conditionPromise(() => !port.querySelector("[data-scroll-preview]"));
    assert.equal(input.value, "original");
    assert.equal(getComputedStyle(input).resize, resize);
    assert.equal(port.scrollHeight, initialHeight);
    port.dispatchEvent(new Event("scroll"));
    await view.destroy();
    assert.equal(modal.hasAttribute("data-scroll-preview"), false);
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
