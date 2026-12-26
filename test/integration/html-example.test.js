const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Styleguide HTML examples", () => {
  let HTMLExample;
  let example;

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    await lumine.packages.activatePackage("styleguide");
    HTMLExample = require("../../lib/html-example");
  });

  afterEach(async () => {
    await example?.destroy();
  });

  it("owns both preview and source editors and releases them on destroy", async () => {
    example = new HTMLExample({
      html: "<lumine-text-editor mini>Example query</lumine-text-editor>",
    });
    globalThis.attachToDOM(example.element);
    const editors = Array.from(example.element.querySelectorAll("lumine-text-editor"), (element) =>
      element.getModel(),
    );
    assert.equal(editors.length, 2);
    assert.equal(editors[0].getText(), "Example query");

    await example.destroy();
    await example.destroy();

    assert.equal(
      editors.every((editor) => editor.isDestroyed()),
      true,
    );
    assert.equal(
      editors.every((editor) => editor.getBuffer().isDestroyed()),
      true,
    );
  });

  it("replaces preview editors without retaining the previous example", async () => {
    example = new HTMLExample({
      html: "<lumine-text-editor mini>First query</lumine-text-editor>",
    });
    globalThis.attachToDOM(example.element);
    const previous = example.previewEditors[0];

    await example.update({ html: "<lumine-text-editor mini>Second query</lumine-text-editor>" });

    assert.equal(previous.isDestroyed(), true);
    assert.equal(example.previewEditors[0].getText(), "Second query");
    assert.equal(example.previewEditors[0].isDestroyed(), false);
  });

  it("lets preview mini editors grow with the configured input typography", async () => {
    example = new HTMLExample({
      html: "<div class='select-list'><lumine-text-editor mini>Example query</lumine-text-editor></div>",
    });
    const host = document.createElement("div");
    host.className = "styleguide";
    host.style.cssText = "width: 600px; --ui-input-font-size: 24px; --ui-row-height: 40px;";
    host.appendChild(example.element);
    globalThis.attachToDOM(host);
    const element = example.refs.preview.querySelector("lumine-text-editor");
    await waitForFrames(() => element.getBoundingClientRect().height >= 42);

    assert.ok(element.getBoundingClientRect().height >= 42);
    assert.equal(element.getModel().getAutoHeight(), true);
  });
});
