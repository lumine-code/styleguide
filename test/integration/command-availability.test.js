const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");

describe("Styleguide example command availability", () => {
  it("requires the menu row's detail and remains local to its live example", async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    const pack = await lumine.packages.activatePackage("styleguide");
    const requireActive = createRequire(path.join(pack.path, "package.json"));
    const { MenuExample } = requireActive("./lib/interactive-examples.jsx");
    const example = new MenuExample();
    lumine.workspace.getElement().append(example.element);
    const command = "styleguide:choose-menu-example";
    assert.equal(lumine.commands.canDispatch(example.element, command), false);
    assert.equal(lumine.commands.dispatch(example.element, command), null);
    assert.equal(lumine.commands.canDispatch(example.element, command, { label: "Alpha" }), true);
    await lumine.commands.dispatch(example.element, command, { label: "Alpha" });
    assert.equal(example.refs.status.textContent, "Selected: Alpha.");
    await example.destroy();
    assert.equal(lumine.commands.canDispatch(example.element, command, { label: "Alpha" }), false);
  });
});
