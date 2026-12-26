const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Styleguide interactive examples", () => {
  let workspaceElement;
  let InputDialogExample;
  let NamedFieldsExample;
  let MenuExample;
  let TooltipExample;
  let ExampleSelectListView;
  let DataTableExample;
  let examples;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    await lumine.packages.activatePackage("language-text");
    await lumine.packages.activatePackage("styleguide");
    ({
      InputDialogExample,
      NamedFieldsExample,
      MenuExample,
      TooltipExample,
    } = require("../../lib/interactive-examples"));
    ExampleSelectListView = require("../../lib/example-select-list-view");
    DataTableExample = require("../../lib/example-data-table");
    examples = [];
  });

  afterEach(async () => {
    await Promise.all(examples.map((example) => example.destroy()));
  });

  function attach(Example) {
    const example = new Example();
    examples.push(example);
    workspaceElement.appendChild(example.element);
    return example;
  }

  it("builds previews without changing focus or opening a menu", () => {
    const focusTarget = document.createElement("button");
    workspaceElement.appendChild(focusTarget);
    focusTarget.focus();

    for (const Example of [
      InputDialogExample,
      NamedFieldsExample,
      MenuExample,
      TooltipExample,
      ExampleSelectListView,
      DataTableExample,
    ]) {
      const example = attach(Example);
      assert.equal(document.activeElement, focusTarget);
      assert.notEqual(example.element.querySelector(".example-js lumine-text-editor"), null);
    }

    assert.equal(examples.find((example) => example instanceof MenuExample).popup, null);
    assert.equal(
      examples
        .find((example) => example instanceof ExampleSelectListView)
        .selectList.getSelectedItem(),
      null,
    );
    focusTarget.remove();
  });

  it("sorts data table numbers and text in both directions without replacing the focused header", () => {
    const example = attach(DataTableExample);
    const { cell, button } = example.headers.get("duration");
    const names = () => [...example.table.tBodies[0].rows].map((row) => row.dataset.name);
    button.focus();
    button.click();
    assert.deepEqual(names(), ["Test", "Package", "Compile"]);
    assert.equal(cell.getAttribute("aria-sort"), "ascending");
    assert.equal(example.headers.get("name").cell.getAttribute("aria-sort"), "none");
    assert.equal(document.activeElement, button);
    button.click();
    assert.deepEqual(names(), ["Compile", "Package", "Test"]);
    assert.equal(cell.getAttribute("aria-sort"), "descending");
    assert.equal(document.activeElement, button);
    const nameHeader = example.headers.get("name");
    nameHeader.button.focus();
    nameHeader.button.click();
    assert.deepEqual(names(), ["Compile", "Package", "Test"]);
    assert.equal(nameHeader.cell.getAttribute("aria-sort"), "ascending");
    assert.equal(cell.getAttribute("aria-sort"), "none");
    nameHeader.button.click();
    assert.deepEqual(names(), ["Test", "Package", "Compile"]);
    assert.equal(nameHeader.cell.getAttribute("aria-sort"), "descending");
    assert.equal(document.activeElement, nameHeader.button);
    assert.equal(button.matches("button.data-table-sort.native-key-bindings[type='button']"), true);
    const staticHeader = example.table.querySelector("th:last-child");
    assert.equal(staticHeader.textContent, "Status");
    assert.equal(staticHeader.hasAttribute("aria-sort"), false);
    assert.equal(staticHeader.querySelector("button"), null);
  });

  it("keeps the current data row independent of focus and destroys its code editors", async () => {
    const example = attach(DataTableExample);
    const current = example.table.querySelector(".current");
    const other = example.table.querySelector('[data-name="Test"]');
    other.focus();
    assert.equal(other.classList.contains("focused"), true);
    assert.equal(current.classList.contains("current"), true);
    example.headers.get("name").button.focus();
    assert.equal(other.classList.contains("focused"), false);
    const editors = [...example.element.querySelectorAll("lumine-text-editor")].map((element) =>
      element.getModel(),
    );
    const firstDestroy = example.destroy();
    assert.equal(example.destroy(), firstDestroy);
    await firstDestroy;
    assert.equal(
      editors.every((editor) => editor.isDestroyed()),
      true,
    );
    assert.equal(example.element.isConnected, false);
    const previousOrder = example.rows.slice();
    example.sort("duration");
    assert.deepEqual(example.rows, previousOrder);
  });

  it("validates input and clears the validation message when the query changes", async () => {
    const example = attach(InputDialogExample);
    await example.submit();
    assert.deepEqual(example.dialog.getStatus(), { type: "error", message: "Enter a name." });
    assert.equal(example.element.querySelector('[role="alert"]').textContent, "Enter a name.");

    const queryChanged = new Promise((resolve) => {
      const subscription = example.dialog.onDidChangeQuery(() => {
        subscription.dispose();
        resolve();
      });
    });
    await example.dialog.setQuery("  Lumine  ");
    await queryChanged;
    assert.equal(example.dialog.getStatus(), null);
    await example.submit();
    assert.deepEqual(example.dialog.getStatus(), { type: "info", message: "Submitted: Lumine." });

    await example.reset();
    assert.equal(example.dialog.getQuery(), "");
    assert.equal(example.dialog.getStatus(), null);
  });

  it("validates and resets the inline form without creating a project", async () => {
    const example = attach(NamedFieldsExample);
    example.submit();
    await example.dialog.update();
    assert.equal(example.element.querySelector('[role="alert"]').textContent, "Enter a name.");
    await example.dialog.setValues({ name: "Guide", location: "Examples" });
    example.submit();
    assert.equal(example.dialog.getStatus().message, "Examples/Guide");
    await example.reset();
    assert.deepEqual(example.dialog.getValues(), { name: "", location: "Projects" });
  });

  it("confirms a selected row through its declared action", async () => {
    const example = attach(ExampleSelectListView);
    await example.selectList.selectItem("two");
    await example.selectList.confirm();

    assert.deepEqual(example.selectList.getStatus(), { type: "info", message: "Selected: two." });
    assert.equal(example.element.querySelector(".status-message").textContent, "Selected: two.");
    assert.equal(example.selectList.supportsKeepOpen(), false);
  });

  it("retains a confirmation when query typography changes without changing its text", async () => {
    const example = attach(ExampleSelectListView);
    await example.selectList.selectItem("two");
    await example.selectList.confirm();
    await example.selectList.setStatus({ type: "info", message: "Selected: two." });
    assert.deepEqual(example.selectList.getStatus(), { type: "info", message: "Selected: two." });
    const query = example.selectList.getQuery();
    const editor = example.selectList.getQueryEditor();
    editor.setTabLength(editor.getTabLength() + 1);

    assert.equal(example.selectList.getQuery(), query);
    assert.deepEqual(example.selectList.getStatus(), { type: "info", message: "Selected: two." });
  });

  it("dispatches menu choices locally and keeps checkbox state on reopening", async () => {
    const example = attach(MenuExample);
    const popup = example.showMenu();
    popup.rootList.items[0].element.click();
    await flushMicrotasks();

    assert.equal(example.refs.status.textContent, "Selected: Alpha.");
    assert.equal(example.popup, null);

    const togglePopup = example.showMenu();
    assert.equal(togglePopup.rootList.items[3].element.getAttribute("aria-checked"), "true");
    togglePopup.rootList.items[3].element.click();
    await flushMicrotasks();
    assert.equal(example.refs.status.textContent, "Example option: off.");

    const reopened = example.showMenu();
    assert.equal(reopened.rootList.items[3].element.getAttribute("aria-checked"), "false");
  });

  it("destroys an open popup and unregisters its local commands only once", async (t) => {
    const example = attach(MenuExample);
    const popup = example.showMenu();
    t.mock.method(popup, "destroy");
    const element = example.element;
    assert.ok(
      lumine.commands
        .findCommands({ target: element })
        .map(({ name }) => name)
        .includes("styleguide:choose-menu-example"),
    );

    const firstDestroy = example.destroy();
    assert.equal(example.destroy(), firstDestroy);
    await firstDestroy;

    assert.equal(popup.destroy.mock.callCount(), 1);
    assert.equal(popup.closed, true);
    assert.ok(
      !lumine.commands
        .findCommands({ target: element })
        .map(({ name }) => name)
        .includes("styleguide:choose-menu-example"),
    );
    assert.equal(example.showMenu(), undefined);
  });

  it("shows real single and composite tooltips and disposes both registrations", async () => {
    const example = attach(TooltipExample);
    const singleTarget = example.refs.single;
    const compositeTarget = example.refs.composite;
    const single = lumine.tooltips.findTooltips(singleTarget)[0];
    const composite = lumine.tooltips.findTooltips(compositeTarget)[0];
    assert.notEqual(single, undefined);
    assert.notEqual(composite, undefined);

    singleTarget.click();
    assert.ok(single.getTooltipElement().textContent.includes("A tooltip from the shared API."));
    compositeTarget.click();
    assert.equal(
      composite.getTooltipElement().querySelectorAll(".tooltip-composite-item").length,
      2,
    );
    assert.notEqual(composite.getTooltipElement().querySelector(".keystroke"), null);

    const firstDestroy = example.destroy();
    assert.equal(example.destroy(), firstDestroy);
    await firstDestroy;
    assert.equal(lumine.tooltips.findTooltips(singleTarget).length, 0);
    assert.equal(lumine.tooltips.findTooltips(compositeTarget).length, 0);
    assert.equal(single.getTooltipElement().isConnected, false);
    assert.equal(composite.getTooltipElement().isConnected, false);
  });

  it("destroys inline query models and code editors when their examples close", async () => {
    for (const Example of [InputDialogExample, ExampleSelectListView]) {
      const example = attach(Example);
      const model = example.dialog ?? example.selectList;
      const queryEditor = model.getQueryEditor();
      const codeEditor = example.element.querySelector(".example-js lumine-text-editor").getModel();
      const firstDestroy = example.destroy();
      assert.equal(example.destroy(), firstDestroy);
      await firstDestroy;

      assert.equal(queryEditor.isDestroyed(), true);
      assert.equal(codeEditor.isDestroyed(), true);
      assert.equal(example.element.isConnected, false);
    }
  });
});
