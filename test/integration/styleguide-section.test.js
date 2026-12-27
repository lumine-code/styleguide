const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Styleguide sections", () => {
  let StyleguideSection;
  let etch;
  let section;
  let childCreated;
  let childDestroyed;
  let ExampleChild;

  beforeEach(async () => {
    await lumine.packages.activatePackage("styleguide");
    StyleguideSection = require("../../lib/styleguide-section");
    etch = require("@lumine-code/etch");
    childCreated = 0;
    childDestroyed = 0;
    ExampleChild = class {
      constructor() {
        childCreated++;
        this.element = document.createElement("div");
        this.element.className = "section-example";
      }

      update() {}

      destroy() {
        childDestroyed++;
        this.element.remove();
      }
    };
  });

  afterEach(async () => {
    await section?.destroy();
    section = null;
  });

  function createSection(props = {}) {
    section = new StyleguideSection({ name: "example", title: "Example", ...props }, [
      etch.dom(ExampleChild),
    ]);
    globalThis.attachToDOM(section.element);
    return section;
  }

  it("keeps collapsed examples lazy and exposes a focusable native toggle", async () => {
    createSection();
    const button = section.element.querySelector(".section-heading > button");
    assert.equal(childCreated, 0);
    assert.equal(section.element.classList.contains("collapsed"), true);
    assert.equal(button.type, "button");
    assert.equal(button.tabIndex, 0);
    assert.equal(button.getAttribute("aria-expanded"), "false");
    button.focus();
    assert.equal(document.activeElement, button);

    button.click();
    await waitForFrames(() => button.getAttribute("aria-expanded") === "true");
    assert.equal(section.collapsed, false);
    assert.equal(childCreated, 1);
    assert.notEqual(section.element.querySelector(".section-example"), null);
    assert.equal(document.activeElement, button);
  });

  it("makes the whole collapsed tile a button and keeps expanded content independent", async () => {
    createSection();
    const host = document.createElement("div");
    host.className = "styleguide";
    host.style.cssText = "position:fixed;top:10px;left:10px;width:340px;height:200px";
    const port = document.createElement("main");
    port.className = "styleguide-sections";
    host.appendChild(port);
    port.appendChild(section.element);
    globalThis.attachToDOM(host);

    const button = section.element.querySelector("button");
    const box = section.element.getBoundingClientRect();
    assert.ok(box.width > 0 && box.height > 0);
    for (const x of [box.left + 2, box.right - 2]) {
      for (const y of [box.top + 2, box.bottom - 3]) {
        assert.equal(document.elementFromPoint(x, y), button);
      }
    }
    document.elementFromPoint(box.right - 2, box.bottom - 3).click();
    await waitForFrames(() => button.getAttribute("aria-expanded") === "true");
    section.element.querySelector(".section-example").click();
    assert.equal(section.collapsed, false);
    assert.equal(document.elementFromPoint(box.left + 2, box.top + 2), button);
    button.click();
    await waitForFrames(() => button.getAttribute("aria-expanded") === "false");
    assert.equal(section.element.getBoundingClientRect().height, box.height);
  });

  it("honors expanded initial state and retains examples between toggles", async () => {
    createSection({ collapsed: false });
    const child = section.element.querySelector(".section-example");
    assert.equal(childCreated, 1);
    assert.equal(section.element.querySelector("button").getAttribute("aria-expanded"), "true");

    await section.collapse();
    assert.equal(childDestroyed, 0);
    assert.equal(section.element.querySelector(".section-example"), child);
    await section.expand();
    assert.equal(childCreated, 1);
    assert.equal(section.element.querySelector(".section-example"), child);
  });

  it("updates titles, children and collapse state and notifies after rendering", async (t) => {
    const callback = t.mock.fn((current) => {
      assert.equal(current, section);
      assert.equal(
        current.element.querySelector("button").getAttribute("aria-expanded"),
        String(!current.collapsed),
      );
    });
    createSection({ onDidExpandOrCollapseSection: callback });
    await section.update({ title: "Updated example", name: "updated", collapsed: false });
    assert.equal(section.element.dataset.name, "updated");
    assert.equal(section.element.querySelector("button").textContent, "Updated example");
    assert.equal(childCreated, 1);
    assert.equal(callback.mock.callCount(), 1);

    await section.expand();
    assert.equal(callback.mock.callCount(), 1);
    await section.update({}, []);
    assert.equal(childDestroyed, 1);
    assert.equal(section.element.querySelector(".section-example"), null);
  });

  it("replaces and removes state-change callbacks", async (t) => {
    const original = t.mock.fn();
    const replacement = t.mock.fn();
    createSection({ onDidExpandOrCollapseSection: original });
    await section.expand();
    assert.equal(original.mock.callCount(), 1);
    await section.update({ onDidExpandOrCollapseSection: replacement });
    await section.collapse();
    assert.equal(original.mock.callCount(), 1);
    assert.equal(replacement.mock.callCount(), 1);
    await section.update({ onDidExpandOrCollapseSection: null });
    await section.expand();
    assert.equal(replacement.mock.callCount(), 1);
  });

  it("destroys loaded child components once and ignores later updates", async (t) => {
    const callback = t.mock.fn();
    createSection({ collapsed: false, onDidExpandOrCollapseSection: callback });
    const pendingUpdate = section.collapse();
    await section.destroy();
    await pendingUpdate;
    await section.destroy();
    await section.expand();
    await section.update({ collapsed: false }, [etch.dom(ExampleChild)]);
    assert.equal(childDestroyed, 1);
    assert.equal(childCreated, 1);
    assert.equal(callback.mock.callCount(), 0);
    assert.equal(section.element.isConnected, false);
  });
});
