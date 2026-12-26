const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const COLOR_PATTERN = /^(rgb|rgba|color|oklch|lab|lch|hsl)/;

function textColorSwatch(styleGuideView) {
  return styleGuideView.element.querySelector(
    '[data-name="variables"] [data-type="color"][data-var="text-color"]',
  );
}

async function waitForTextColorSwatch(styleGuideView) {
  let swatch;
  await conditionPromise(
    () => (swatch = textColorSwatch(styleGuideView)) != null,
    "the text color swatch to render",
  );
  return swatch;
}

describe("Style Guide", () => {
  let workspaceElement;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    await lumine.packages.activatePackage("language-text");
    await lumine.packages.activatePackage("styleguide");
  });

  describe("the Styleguide view", () => {
    let styleGuideView;
    beforeEach(async () => {
      styleGuideView = await lumine.workspace.open("lumine://styleguide");
    });

    it("opens the style guide", () => {
      assert.ok(styleGuideView.element.textContent.includes("Styleguide"));
    });

    it("closes views owned by the package on deactivation", async () => {
      await waitForTextColorSwatch(styleGuideView);
      await conditionPromise(
        () => styleGuideView.element.querySelectorAll("lumine-text-editor").length > 5,
        "the preview and source editors to render",
      );
      const editors = Array.from(
        styleGuideView.element.querySelectorAll("lumine-text-editor"),
        (element) => element.getModel(),
      );
      await lumine.packages.deactivatePackage("styleguide");

      assert.equal(lumine.workspace.paneForItem(styleGuideView), undefined);
      assert.equal(styleGuideView.destroyed, true);
      assert.equal(
        editors.every((editor) => editor.isDestroyed()),
        true,
      );
    });

    it("cancels pending examples when a newly created view is destroyed immediately", async (t) => {
      await lumine.workspace.paneForItem(styleGuideView).destroyItem(styleGuideView, true);
      await styleGuideView.destroy();
      const dialog = t.mock.method(lumine.workspace, "buildInputDialog");
      const list = t.mock.method(lumine.workspace, "buildSelectList");
      styleGuideView = lumine.packages
        .getActivePackage("styleguide")
        .mainModule.createStyleguideView({
          uri: "lumine://styleguide",
        });

      await styleGuideView.destroy();

      assert.equal(dialog.mock.callCount(), 0);
      assert.equal(list.mock.callCount(), 0);
      assert.equal(styleGuideView.element.isConnected, false);
    });

    it("assigns a grammar to its editors even if present before the correct grammar is added", async () => {
      // Sections render on later animation frames and the grammar assignment
      // happens asynchronously after the language package activates, so poll
      // instead of sleeping for a fixed interval.
      await conditionPromise(
        () => styleGuideView.element.querySelector(".example-html lumine-text-editor") != null,
        "the HTML example editor to render",
      );
      const editor = styleGuideView.element.querySelector(".example-html lumine-text-editor");
      const te = editor.getModel();
      assert.equal(te.getGrammar()?.scopeName, "text.plain");

      await lumine.packages.activatePackage("language-html");
      await conditionPromise(
        () => te.getGrammar()?.scopeName === "text.html.basic",
        "the HTML grammar to be assigned",
      );

      assert.equal(te.getGrammar()?.scopeName, "text.html.basic");
    });

    it("documents every public variable and its contract metadata", async () => {
      await waitForTextColorSwatch(styleGuideView);
      const variableNames = Array.from(
        styleGuideView.element.querySelectorAll('[data-name="variables"] [data-var]'),
      ).map((el) => el.dataset.var);

      const definitions = lumine.themes.getVariables();
      assert.deepEqual(variableNames.slice().sort(), definitions.map(({ name }) => name).sort());
      assert.equal(new Set(variableNames).size, definitions.length);
      for (const definition of definitions) {
        const row = styleGuideView.element.querySelector(`[data-var="${definition.name}"]`);
        assert.equal(row.dataset.type, definition.type);
        assert.equal(row.dataset.scope, definition.scope);
        assert.equal(row.querySelector(".is-description").textContent, definition.description);
        assert.equal(
          row.parentElement.classList.contains("variable-colors"),
          definition.type === "color",
        );
        assert.equal(
          row.parentElement.classList.contains("variable-values"),
          definition.type !== "color",
        );
      }
    });

    it("resolves each value according to its type, including unitless values", async () => {
      await waitForTextColorSwatch(styleGuideView);
      const stylesheet = lumine.styles.addStyleSheet(
        `:root {
          --text-color: rgb(12, 34, 56);
          --ui-font-size: 17px;
          --ui-border-radius: 7px;
          --ui-font-family: "Contract Font";
          --prose-line-height: 1.75;
          --overlay-backdrop-opacity: 0.42;
          --use-custom-controls: false;
        }`,
        { priority: 3 },
      );
      try {
        styleGuideView.updateResolvedValues();
        const value = (name) =>
          styleGuideView.element.querySelector(`[data-var="${name}"] > .is-value`).textContent;
        assert.equal(value("text-color"), "rgb(12, 34, 56)");
        assert.equal(value("ui-font-size"), "17px");
        assert.equal(value("ui-border-radius"), "7px");
        assert.ok(value("ui-font-family").includes("Contract Font"));
        assert.equal(value("prose-line-height"), "1.75");
        assert.equal(value("overlay-backdrop-opacity"), "0.42");
        assert.equal(value("use-custom-controls"), "false");
      } finally {
        stylesheet.dispose();
      }
    });

    it("keeps short values readable in a narrow variable table", async () => {
      await waitForTextColorSwatch(styleGuideView);
      styleGuideView.element.style.width = "400px";
      styleGuideView.updateResolvedValues();

      for (const name of ["overlay-backdrop-opacity", "ui-font-size", "use-custom-controls"]) {
        const label = styleGuideView.element.querySelector(`[data-var="${name}"] > .is-value`);
        const text = document.createRange();
        text.selectNodeContents(label);
        assert.equal(text.getClientRects().length, 1, name);
      }
    });

    it("resolves editor line height as a line height and preserves normal", async () => {
      await waitForTextColorSwatch(styleGuideView);
      const stylesheet = lumine.styles.addStyleSheet(
        "lumine-workspace { --editor-font-size: 20px; --editor-line-height: 150%; }",
        { sourcePath: "styleguide-line-height-spec", priority: 3 },
      );
      try {
        styleGuideView.updateResolvedValues();
        const row = styleGuideView.element.querySelector('[data-var="editor-line-height"]');
        assert.equal(row.dataset.type, "line-height");
        assert.equal(row.querySelector(".is-value").textContent, "30px");
        lumine.styles.addStyleSheet("lumine-workspace { --editor-line-height: normal; }", {
          sourcePath: "styleguide-line-height-spec",
          priority: 3,
        });
        styleGuideView.updateResolvedValues();
        assert.equal(row.querySelector(".is-value").textContent, "normal");
      } finally {
        stylesheet.dispose();
      }
    });

    it("refreshes accent labels when the system accent changes and is removed", async (t) => {
      await waitForTextColorSwatch(styleGuideView);
      styleGuideView.updateResolvedValues();
      const label = styleGuideView.element.querySelector(
        '[data-var="accent-indicator-color"] > .is-value',
      );
      const originalValue = label.textContent;
      const originalSource = lumine.config.get("theme.accentSource");
      const originalAccent = lumine.themes.systemAccentColor;
      t.mock.method(lumine.themes.applicationDelegate, "invokeApp", async () => "#123456");
      const themeSwitch = t.mock.fn();
      const subscription = lumine.themes.onDidChangeActiveThemes(themeSwitch);
      try {
        lumine.config.set("theme.accentSource", "system");
        await lumine.themes.refreshSystemAccentColor();
        await conditionPromise(
          () => label.textContent === "rgb(18, 52, 86)",
          "initial accent label",
        );
        lumine.themes.systemAccentColor = "#654321";
        lumine.themes.applyAccentColor();
        await conditionPromise(
          () => label.textContent === "rgb(101, 67, 33)",
          "updated accent label",
        );
        lumine.config.set("theme.accentSource", "theme");
        lumine.themes.applyAccentColor();
        await conditionPromise(() => label.textContent === originalValue, "theme accent restored");
        assert.equal(themeSwitch.mock.callCount(), 0);
      } finally {
        subscription.dispose();
        lumine.config.set("theme.accentSource", originalSource);
        lumine.themes.systemAccentColor = originalAccent;
        lumine.themes.applyAccentColor();
      }
    });

    it("does not auto-select an item in the showcase select list", async () => {
      let liveExample;
      await conditionPromise(() => {
        const section = styleGuideView.element.querySelector('[data-name="select-list"]');
        liveExample = section?.querySelector(".example") ?? null;
        const rows = liveExample?.querySelectorAll(
          ".select-list .list-group > li:not(.select-list-separator)",
        );
        return rows?.length === 3;
      }, "the showcase select list and its rows to render");

      // A selected item would call scrollIntoViewIfNeeded and scroll the whole
      // styleguide down to this mid-page example on open.
      assert.equal(liveExample.querySelector(".select-list .selected"), null);
    });

    it("labels each variable swatch with the active theme's resolved value", async () => {
      const swatch = await waitForTextColorSwatch(styleGuideView);
      await conditionPromise(
        () => COLOR_PATTERN.test(swatch.querySelector(".is-value")?.textContent),
        "the active theme color to resolve",
      );
      const value = swatch.querySelector(".is-value");
      assert.notEqual(value, null);
      // The active theme resolves --text-color to a concrete color.
      assert.match(value.textContent, new RegExp(COLOR_PATTERN));
    });

    it("resolves variables when expanding a restored collapsed section", async () => {
      await lumine.workspace.paneForItem(styleGuideView).destroyItem(styleGuideView, true);
      styleGuideView = lumine.packages
        .getActivePackage("styleguide")
        .mainModule.createStyleguideView({
          uri: "lumine://styleguide",
          collapsedSections: ["variables"],
        });
      lumine.workspace.getActivePane().addItem(styleGuideView);
      lumine.workspace.getActivePane().activateItem(styleGuideView);
      assert.equal(textColorSwatch(styleGuideView), null);

      await styleGuideView.expandAll();
      const swatch = await waitForTextColorSwatch(styleGuideView);
      await conditionPromise(
        () => COLOR_PATTERN.test(swatch.querySelector(".is-value")?.textContent),
        "the expanded section's values to resolve",
      );
      assert.match(swatch.querySelector(".is-value").textContent, new RegExp(COLOR_PATTERN));
    });

    it("waits for a disconnected view to reconnect before resolving values", async () => {
      const swatch = await waitForTextColorSwatch(styleGuideView);
      const originalParent = styleGuideView.element.parentNode;
      styleGuideView.resolvedValuesFrame.cancel();
      styleGuideView.element.remove();
      swatch.querySelector(".is-value")?.remove();

      styleGuideView.scheduleResolvedValues();
      const observer = styleGuideView.connectionObserver;
      assert.equal(observer instanceof MutationObserver, true);
      styleGuideView.scheduleResolvedValues();
      assert.equal(styleGuideView.connectionObserver, observer);
      assert.equal(swatch.querySelector(".is-value"), null);

      originalParent.appendChild(styleGuideView.element);
      await conditionPromise(
        () => COLOR_PATTERN.test(swatch.querySelector(".is-value")?.textContent),
        "the reconnected view's theme color to resolve",
      );
      assert.equal(styleGuideView.connectionObserver, null);
    });

    it("batches variable measurements in the current document and retires its outstanding frame", async (t) => {
      const frame = document.createElement("iframe");
      globalThis.attachToDOM(frame);
      const owner = frame.contentWindow;
      const callbacks = [];
      t.mock.method(owner, "requestAnimationFrame", (callback) => callbacks.push(callback));
      const cancel = t.mock.method(owner, "cancelAnimationFrame", () => {});
      const main = lumine.packages.getActivePackage("styleguide").mainModule;
      const view = main.createStyleguideView({
        uri: "lumine://styleguide",
        collapsedSections: styleGuideView.sections
          .filter((section) => section.name !== "variables")
          .map((section) => section.name),
      });
      try {
        owner.document.body.style.setProperty("--text-color", "rgb(12, 34, 56)");
        owner.document.body.appendChild(view.element);
        view.didAttachToWindow();
        const swatch = await waitForTextColorSwatch(view);
        view.scheduleResolvedValues();
        view.scheduleResolvedValues();
        assert.equal(callbacks.length, 1);
        const read = t.mock.method(owner, "getComputedStyle");
        callbacks[0](1);
        assert.ok(read.mock.callCount() > 0);
        const label = swatch.querySelector(".is-value");
        assert.equal(label.textContent, "rgb(12, 34, 56)");
        const text = label.firstChild;
        const probe = read.mock.calls.at(0).arguments[0];
        read.mock.resetCalls();
        view.updateResolvedValues();
        assert.equal(read.mock.calls.at(0).arguments[0], probe);
        assert.equal(label.firstChild, text);

        view.scheduleResolvedValues();
        document.body.appendChild(view.element);
        view.didAttachToWindow();
        assert.ok(cancel.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [2])));
        const update = t.mock.method(view, "updateResolvedValues");
        callbacks[1](2);
        assert.equal(update.mock.callCount(), 0);
        assert.equal(view.resolvedValuesFrame.pending, true);
        await view.destroy();
        assert.equal(view.resolvedValuesFrame.pending, false);
        assert.equal(update.mock.callCount(), 0);
      } finally {
        await view.destroy();
        frame.remove();
      }
    });

    it("clears scheduled work and listeners idempotently on destroy", async (t) => {
      await waitForTextColorSwatch(styleGuideView);
      styleGuideView.element.remove();
      styleGuideView.scheduleResolvedValues();
      const disconnect = t.mock.method(styleGuideView.connectionObserver, "disconnect");
      const schedule = t.mock.method(styleGuideView, "scheduleResolvedValues");
      const heading = styleGuideView.element.querySelector(".section-toggle");

      const destroyed = styleGuideView.destroy();
      assert.equal(styleGuideView.destroy(), destroyed);
      heading.click();
      await destroyed;

      assert.equal(disconnect.mock.callCount(), 1);
      assert.equal(styleGuideView.resolvedValuesFrame.pending, false);
      assert.equal(styleGuideView.connectionObserver, null);
      assert.equal(schedule.mock.callCount(), 0);
    });
  });
});
