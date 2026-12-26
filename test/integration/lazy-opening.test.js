const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Styleguide native opening", () => {
  let main, pack, views;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    if (lumine.packages.isPackageLoaded("styleguide"))
      await lumine.packages.unloadPackage("styleguide");
    pack = await lumine.packages.activatePackage("styleguide");
    main = pack.mainModule;
    views = [];
  });

  afterEach(async () => {
    for (const view of views) await view.destroy();
    await lumine.packages.unloadPackage("styleguide");
  });

  async function holdImport(t) {
    const module = await main.importViewRuntime();
    const { promise, resolve } = Promise.withResolvers();
    t.mock.method(main, "importViewRuntime", () => promise);
    return () => resolve(module);
  }

  it("retains a synchronous restoration factory", (t) => {
    t.mock.method(main, "importViewRuntime");
    const view = main.createStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    assert.equal(view.then, undefined);
    assert.equal(main.importViewRuntime.mock.callCount(), 0);
  });

  it("shares native loading across calls and keeps current CommonJS constructor identity", async (t) => {
    t.mock.method(main, "importViewRuntime");
    const [first, second] = await Promise.all([main.loadViewRuntime(), main.loadViewRuntime()]);
    assert.equal(first, second);
    assert.equal(main.importViewRuntime.mock.callCount(), 1);
    const view = await lumine.workspace.open("lumine://styleguide");
    views.push(view);
    const View = require(path.join(pack.path, "lib/styleguide-view.jsx"));
    assert.equal(view instanceof View, true);
  });

  it("does not construct a view after its pending opener is aborted", async (t) => {
    const release = await holdImport(t);
    const controller = new AbortController();
    t.mock.method(main, "createStyleguideView");
    const pending = main.openStyleguideView(
      { uri: "lumine://styleguide" },
      { signal: controller.signal },
    );
    controller.abort();
    release();
    assert.equal(await pending, undefined);
    assert.equal(main.createStyleguideView.mock.callCount(), 0);
  });

  it("does not create an old view after its package is reloaded", async (t) => {
    const release = await holdImport(t);
    const retired = main;
    t.mock.method(retired, "createStyleguideView");
    const pending = main.openStyleguideView({ uri: "lumine://styleguide" });
    await lumine.packages.unloadPackage("styleguide");
    main = (await lumine.packages.activatePackage("styleguide")).mainModule;
    release();
    assert.equal(await pending, undefined);
    assert.equal(retired.createStyleguideView.mock.callCount(), 0);
    const view = await main.openStyleguideView({ uri: "lumine://styleguide" });
    views.push(view);
    assert.equal(view.destroyed, false);
  });

  it("allows the next opener to retry a failed import", async (t) => {
    t.mock.method(main, "importViewRuntime").mock.mockImplementationOnce(async () => {
      throw new Error("Held styleguide import failed");
    });
    await assert.rejects(
      main.openStyleguideView({ uri: "lumine://styleguide" }),
      (error) => error instanceof Error && error.message === "Held styleguide import failed",
    );
    views.push(await main.openStyleguideView({ uri: "lumine://styleguide" }));
    assert.equal(main.importViewRuntime.mock.callCount(), 2);
  });

  it("does not construct into a presentation window closed during import", async (t) => {
    const window = await lumine.workspace.openEditorWindow({ show: false });
    const release = await holdImport(t);
    t.mock.method(main, "createStyleguideView");
    const pending = main.openStyleguideView({ uri: "lumine://styleguide" }, { window });
    await lumine.workspace.discardEditorWindows();
    release();
    assert.equal(await pending, undefined);
    assert.equal(main.createStyleguideView.mock.callCount(), 0);
  });
});
