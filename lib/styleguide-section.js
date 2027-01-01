const etch = require("@lumine-code/etch");
const { dom } = etch;

// Most examples have a heading and a preview with a native editor. Keep the
// larger galleries from attaching all their editors in one frame.
const CHILDREN_PER_FRAME = 7;

module.exports = class StyleguideSection {
  constructor(props, children = []) {
    this.collapsed = props.collapsed ?? true;
    this.loaded = !this.collapsed;
    this.title = props.title;
    this.name = props.name;
    this.children = children;
    this.onDidExpandOrCollapseSection = props.onDidExpandOrCollapseSection;
    this.destroyed = false;
    etch.initialize(this);
    if (props.onDidInitialize) {
      props.onDidInitialize(this);
    }
  }

  render() {
    // The sections scroll inside the main viewport. Their examples already
    // use inline gutters. Declare that here so mounting each editor needn't
    // read the computed overflow of every new ancestor.
    return dom(
      "section",
      {
        className: `bordered${this.collapsed ? " collapsed" : ""}`,
        dataset: { name: this.name, scrollbarLayout: "gutter" },
      },
      dom(
        "h2",
        { className: "section-heading" },
        dom(
          "button",
          {
            className: "section-toggle",
            type: "button",
            attributes: { "aria-expanded": String(!this.collapsed) },
            onclick: () => this.toggle(),
          },
          this.title,
        ),
      ),
      this.loaded ? this.children.slice(0, this.initialLimit) : [],
    );
  }

  update(props = {}, children) {
    if (this.destroyed) return Promise.resolve();
    if (Object.hasOwn(props, "title")) {
      this.title = props.title;
    }

    if (Object.hasOwn(props, "name")) {
      this.name = props.name;
    }

    if (children !== undefined) {
      this.children = children;
      this.initialLimit = undefined;
    }

    if (Object.hasOwn(props, "onDidExpandOrCollapseSection")) {
      this.onDidExpandOrCollapseSection = props.onDidExpandOrCollapseSection;
    }

    const changed = Object.hasOwn(props, "collapsed") && this.collapsed !== props.collapsed;
    if (changed) {
      this.collapsed = props.collapsed;
      this.loaded ||= !this.collapsed;
      if (!this.collapsed) this.initialLimit = undefined;
    }
    return this.renderUpdate(changed);
  }

  load() {
    if (this.destroyed || this.loaded) return Promise.resolve();
    this.loaded = true;
    return this.renderUpdate(false);
  }

  toggle() {
    return this.collapsed ? this.expand() : this.collapse();
  }

  expand() {
    return this.setCollapsed(false);
  }

  // The parent owns this frame. Once the heading is visible, a user's
  // collapse or explicit expansion takes priority over further batches.
  appendInitialChildren() {
    if (this.destroyed || (this.loaded && (this.collapsed || !this.initialLimit))) return true;
    const first = !this.loaded;
    const end = (this.initialLimit ?? 0) + CHILDREN_PER_FRAME;
    this.initialLimit = end < this.children.length ? end : undefined;
    this.collapsed = false;
    this.loaded = true;
    etch.updateSync(this);
    if (first) this.onDidExpandOrCollapseSection?.(this);
    return !this.initialLimit;
  }

  collapse() {
    return this.setCollapsed(true);
  }

  setCollapsed(collapsed) {
    const changed = this.collapsed !== collapsed;
    if (this.destroyed || (!changed && (collapsed || !this.initialLimit))) return Promise.resolve();
    if (!collapsed) this.initialLimit = undefined;
    this.collapsed = collapsed;
    this.loaded ||= !collapsed;
    return this.renderUpdate(changed);
  }

  // A collapsed section can retain mounted examples with a zero width.
  // Resolve their wrapped heights before the outer scrollbar measures it.
  prepareExamples() {
    if (
      this.destroyed ||
      this.collapsed ||
      !this.element.isConnected ||
      this.element.closest("[data-pane-layout-inactive]")
    )
      return;
    for (const editor of this.element.querySelectorAll(".example-code lumine-text-editor"))
      editor.prepareOffscreenLines?.();
  }

  renderUpdate(changed) {
    return etch.update(this).then(() => {
      this.prepareExamples();
      if (changed && !this.destroyed) this.onDidExpandOrCollapseSection?.(this);
    });
  }

  destroy() {
    if (!this.destroyed) {
      this.destroyed = true;
      this.onDidExpandOrCollapseSection = null;
      this.children = [];
      this.destructionPromise = etch.destroy(this);
    }
    return this.destructionPromise;
  }
};
