const { CompositeDisposable } = require("lumine");

// Etch holds its scheduler per copy of the library, and this package resolves
// its own copy — so the assignment the editor makes on core's copy never
// reaches it. Point it at the view registry before anything renders, or this
// package's DOM writes land on an animation frame of their own alongside the
// editor's and force a synchronous reflow.
function ensureEtch() {
  require("@lumine-code/etch").setScheduler(lumine.views);
}

let StyleguideView = null;
let runtimePromise = null;

const STYLEGUIDE_URI = "lumine://styleguide";

function currentView() {
  return StyleguideView && lumine.workspace.getPaneItemForSingletonKey(StyleguideView.singletonKey);
}

module.exports = {
  activate() {
    const owner = new CompositeDisposable();
    this.subscriptions = owner;
    owner.add(
      lumine.workspace.addOpener((uri, options) => {
        if (uri === STYLEGUIDE_URI && this.subscriptions === owner)
          return this.openStyleguideView({ uri }, options);
      }),
    );
    owner.add(
      lumine.commands.add("lumine-workspace", "styleguide:show", () =>
        lumine.workspace.open(currentView() ?? STYLEGUIDE_URI),
      ),
    );
  },

  async deactivate() {
    const owner = this.subscriptions;
    if (!owner) return;
    const item = currentView();
    this.subscriptions = null;
    owner.dispose();
    if (item && (await lumine.workspace.paneForItem(item)?.destroyItem(item, true)))
      await item.destructionPromise;
  },

  createStyleguideView(state) {
    ensureEtch();
    if (StyleguideView == null) StyleguideView = require("./styleguide-view");
    return new StyleguideView(state);
  },

  importViewRuntime() {
    ensureEtch();
    return import("./styleguide-view.jsx");
  },

  loadViewRuntime() {
    if (StyleguideView != null) return Promise.resolve(StyleguideView);
    if (runtimePromise == null) {
      runtimePromise = this.importViewRuntime()
        .then((module) => (StyleguideView = module.default ?? module))
        .catch((error) => {
          runtimePromise = null;
          throw error;
        });
    }
    return runtimePromise;
  },

  async openStyleguideView(state, { signal, window, pane } = {}) {
    const owner = this.subscriptions;
    window ??= pane && lumine.workspace.getWindowForElement(lumine.views.getView(pane));
    window ??= lumine.workspace.getFocusedWindow() ?? lumine.workspace.getMainWindow();
    const snapshot = { ...state, collapsedSections: [...(state.collapsedSections ?? [])] };
    const isCurrent = () =>
      owner != null &&
      this.subscriptions === owner &&
      !signal?.aborted &&
      !window.isDestroyed() &&
      !pane?.isDestroyed();
    if (!isCurrent()) return;
    await this.loadViewRuntime();
    if (!isCurrent()) return;
    const existing = currentView();
    if (existing) return existing;
    const view = this.createStyleguideView(snapshot);
    if (!isCurrent()) {
      await view.destroy();
      return;
    }
    return view;
  },
};
