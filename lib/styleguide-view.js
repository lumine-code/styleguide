const { AnimationFrame, CompositeDisposable, Disposable } = require("lumine");
const etch = require("@lumine-code/etch");
const { dom } = etch;
const dedent = require("./dedent");
const CodeBlock = require("./code-block");
const trackScrollPresentation = require("./scroll-presentation");
const HTMLExample = require("./html-example");
const StyleguideSection = require("./styleguide-section");
const ExampleSelectListView = require("./example-select-list-view");
const DataTableExample = require("./example-data-table");
const ICON_NAMES = require("./icon-names.json");
const {
  InputDialogExample,
  NamedFieldsExample,
  MenuExample,
  TooltipExample,
} = require("./interactive-examples");

const VARIABLE_PROPERTIES = {
  color: "color",
  "font-family": "fontFamily",
  length: "width",
  "line-height": "lineHeight",
};

class SelectBoxExample {
  constructor({ onDidInitialize } = {}) {
    this.destroyed = false;
    this.controller = lumine.menu.createSelectBox({
      className: "input-select",
      ariaLabel: "Example option",
      items: ["Option 1", "Option 2", "Option 3"],
      value: "Option 1",
    });
    etch.initialize(this);
    this.refs.rendered.appendChild(this.controller.element);
    onDidInitialize?.(this);
  }

  update() {
    return Promise.resolve();
  }

  render() {
    const code = dedent`
      const selectBox = lumine.menu.createSelectBox({
        items: ['Option 1', 'Option 2', 'Option 3'],
        value: 'Option 1'
      })
    `;
    return dom(
      "div",
      { className: "example" },
      dom("div", {
        ref: "rendered",
        className: "example-rendered",
        attributes: { "data-scroll-wheel": "" },
      }),
      dom(
        "div",
        { className: "example-code" },
        dom(CodeBlock, { cssClass: "example-js", grammarScopeName: "source.js", code: code }),
      ),
    );
  }

  destroy() {
    if (this.destroyed) return this.destructionPromise;
    this.destroyed = true;
    this.controller.destroy();
    this.destructionPromise = etch.destroy(this);
    return this.destructionPromise;
  }
}

module.exports = class StyleguideView {
  static singletonKey = "styleguide:main";

  constructor(props) {
    this.uri = props.uri;
    this.collapsedSections = props.collapsedSections ? new Set(props.collapsedSections) : new Set();
    this.sections = [];
    this.examples = new Set();
    this.themeVariables = lumine.themes.getVariables();
    etch.initialize(this);
    this.destroyed = false;
    this.resolvedValuesFrame = new AnimationFrame();
    this.sectionFrame = new AnimationFrame();
    this.pendingSections = new Set();
    this.connectionObserver = null;
    this.connectionTarget = null;
    for (const section of this.sections) {
      if (!this.collapsedSections.size && section !== this.refs.variables) {
        // The variables gallery fills the initial viewport. Append the
        // examples below it in reading order, without moving loaded rows.
        section.element.hidden = true;
        this.pendingSections.add(section);
      } else if (!this.collapsedSections.has(section.name)) {
        section.expand();
      } else if (section.name !== "variables" && section.name !== "icons") {
        // Restored code examples can tokenize while the section is closed.
        // Leave the two galleries without sources unmounted until requested.
        section.load();
      }
    }

    // Fill in the resolved value of every theme variable next to its swatch,
    // and keep it current as the active theme changes or sections expand.
    this.disposables = new CompositeDisposable(
      this.resolvedValuesFrame,
      this.sectionFrame,
      lumine.scrollbars.bindNavigation(this.refs.content, { wheel: true }),
      trackScrollPresentation(this.refs.content),
    );
    // Keep the pane root neutral so Chromium can retain the examples' layout
    // without exposing an inactive tab to keyboard or pointer input.
    this.element.focus = () => {
      if (this.destroyed || this.element.hasAttribute("data-pane-layout-inactive")) return;
      this.refs.content.focus({ preventScroll: true });
    };
    this.disposables.add(
      new Disposable(() => {
        delete this.element.focus;
      }),
    );
    this.disposables.add(lumine.themes.onDidChangeVariables(() => this.scheduleResolvedValues()));
    if (this.pendingSections.size) {
      const port = this.refs.content;
      port.setAttribute("aria-busy", "true");
      // The scroll event may arrive after the next section has changed the
      // extent. Only an explicit End asks to follow the growing document.
      this.endCommand = lumine.commands.onDidDispatch((event) => {
        if (event.type === "core:move-to-bottom" && event.currentTarget === port)
          this.bottomRequest = port.scrollTop;
      });
      port.addEventListener("scroll", this.checkEndPosition, { passive: true });
    }
    this.scheduleResolvedValues();
  }

  checkEndPosition = () => {
    if (
      this.bottomRequest != null &&
      !this.element.hasAttribute("data-pane-layout-inactive") &&
      this.refs.content.scrollTop !== this.bottomRequest
    )
      this.bottomRequest = null;
  };

  scheduleSections() {
    const port = this.refs.content;
    if (this.destroyed || !port.hasAttribute("aria-busy") || this.sectionFrame.pending) return;
    const owner = this.element.ownerDocument.defaultView;
    this.sectionFrame.schedule(owner, () => {
      if (
        owner !== this.element.ownerDocument.defaultView ||
        !this.element.isConnected ||
        this.element.hasAttribute("data-pane-layout-inactive")
      )
        return this.scheduleResolvedValues();

      const section = this.pendingSections.values().next().value;
      if (!section) {
        // The last section's native editors measured their rows before this
        // frame. Respect End during loading unless a newer scroll took over.
        if (this.bottomRequest != null && port.scrollTop === this.bottomRequest)
          port.scrollTop = port.scrollHeight;
        this.exposeRemainingSections();
        return;
      }
      if (section.appendInitialChildren()) this.pendingSections.delete(section);
      if (this.destroyed) return;
      section.element.hidden = false;
      section.prepareExamples();
      this.scheduleSections();
    });
  }

  exposeRemainingSections() {
    this.sectionFrame.cancel();
    for (const section of this.pendingSections) section.element.hidden = false;
    this.pendingSections.clear();
    this.endCommand?.dispose();
    this.endCommand = null;
    this.refs.content.removeEventListener("scroll", this.checkEndPosition);
    this.bottomRequest = null;
    this.refs.content.removeAttribute("aria-busy");
  }

  destroy() {
    if (this.destroyed) return this.destructionPromise;
    this.destroyed = true;
    this.disconnectConnectionObserver();
    this.variableMeasurements = null;
    this.disposables?.dispose();
    this.endCommand?.dispose();
    this.refs.content.removeEventListener("scroll", this.checkEndPosition);
    this.pendingSections.clear();
    const destructions = this.sections.map((section) => section.destroy());
    destructions.push(...Array.from(this.examples, (example) => example.destroy()));
    this.examples.clear();
    destructions.push(etch.destroy(this));
    this.sections = [];
    this.destructionPromise = Promise.all(destructions);
    return this.destructionPromise;
  }

  disconnectConnectionObserver() {
    this.connectionObserver?.disconnect();
    this.connectionObserver = null;
    this.connectionTarget = null;
  }

  scheduleResolvedValues() {
    if (this.destroyed || !this.refs.variables.loaded) return;
    const document = this.element.ownerDocument;
    // Measuring a probe inside a skipped subtree forces its layout. Wait for
    // a reveal only when a theme change actually needs an update.
    const inactive = this.element.hasAttribute("data-pane-layout-inactive");
    if (inactive || !this.element.isConnected) {
      this.resolvedValuesFrame.cancel();
      const target = inactive ? this.element : document;
      if (this.connectionTarget === target) return;
      this.disconnectConnectionObserver();
      if (!document.defaultView) return;
      const observer = new document.defaultView.MutationObserver(() => {
        if (this.connectionObserver === observer && (inactive || this.element.isConnected))
          this.scheduleResolvedValues();
      });
      this.connectionTarget = target;
      this.connectionObserver = observer;
      observer.observe(
        target,
        inactive
          ? { attributeFilter: ["data-pane-layout-inactive"] }
          : { childList: true, subtree: true },
      );
      return;
    }

    // The visibility observer runs after the activation's DOM writes. Apply
    // the queued theme here so the first frame uses the new swatch labels.
    const revealed = this.connectionTarget === this.element;
    this.disconnectConnectionObserver();
    this.scheduleSections();
    if (revealed) return this.updateResolvedValues();
    this.resolvedValuesFrame.schedule(document.defaultView, () => {
      if (
        !this.element.isConnected ||
        this.element.ownerDocument !== document ||
        this.element.hasAttribute("data-pane-layout-inactive")
      )
        this.scheduleResolvedValues();
      else this.updateResolvedValues();
    });
  }

  serialize() {
    return {
      deserializer: this.constructor.name,
      collapsedSections: this.sections
        .filter(
          (section) => section.collapsed && (section.loaded || !this.pendingSections.has(section)),
        )
        .map((section) => section.name),
      uri: this.uri,
    };
  }

  didAttachToWindow() {
    // Adoption can keep the same inactive root but retire its observer's window.
    this.disconnectConnectionObserver();
    this.sectionFrame.cancel();
    this.scheduleResolvedValues();
  }

  canCopy() {
    return false;
  }

  getSingletonKey() {
    return StyleguideView.singletonKey;
  }

  update() {
    return Promise.resolve();
  }

  getURI() {
    return this.uri;
  }

  getTitle() {
    return "Styleguide";
  }

  getIconName() {
    return "paintcan";
  }

  expandAll() {
    this.exposeRemainingSections();
    return Promise.all(this.sections.map((section) => section.expand()));
  }

  collapseAll() {
    this.exposeRemainingSections();
    return Promise.all(this.sections.map((section) => section.collapse()));
  }

  render() {
    return dom(
      "div",
      {
        className: "styleguide pane-item native-key-bindings",
        attributes: { "data-scrollbar-kind": "panel", "data-retain-pane-layout": "" },
      },
      dom(
        "header",
        { className: "styleguide-header" },
        dom(
          "div",
          { className: "styleguide-intro" },
          dom("h1", null, "Styleguide"),
          dom("p", null, "Explore the editor's components and theme variables."),
        ),
        dom(
          "div",
          { className: "styleguide-controls btn-group" },
          dom(
            "button",
            { type: "button", className: "btn", onclick: () => this.collapseAll() },
            "Collapse All",
          ),
          dom(
            "button",
            { type: "button", className: "btn", onclick: () => this.expandAll() },
            "Expand All",
          ),
        ),
      ),
      // Each example owns its hover state. Muting the whole document on the first
      // wheel frame would restyle the source tokens in every example.
      dom(
        "main",
        {
          className: "styleguide-sections",
          ref: "content",
          tabIndex: "-1",
          attributes: { "data-scroll-hover-scope": "local" },
        },
        dom(
          StyleguideSection,
          {
            ref: "variables",
            onDidInitialize: this.didInitializeSection.bind(this),
            onDidExpandOrCollapseSection: (section) => {
              if (!section.collapsed) this.scheduleResolvedValues();
            },
            name: "variables",
            title: "Variables",
          },
          dom(
            "p",
            null,
            "Use these CSS custom properties in your stylesheets, for example",
            " ",
            dom("code", null, "color: var(--text-color);"),
            ". The tables show their current resolved values, with color previews and descriptions.",
          ),
          this.renderVariableGroups(),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "authoring-themes",
            title: "Authoring themes",
          },
          dom(
            "p",
            null,
            "A theme sets the variables above. Themes come in two types — a ",
            dom("code", null, "ui"),
            " ",
            "theme styles the chrome (docks, tabs, panels) and a ",
            dom("code", null, "syntax"),
            " theme styles the editor — and the two are chosen independently, so a UI theme can pair with any syntax theme.",
          ),
          dom("h3", null, "The palette"),
          dom(
            "p",
            null,
            "A theme defines its palette as CSS custom properties in a ",
            dom("code", null, "variables.css"),
            " ",
            "file. Color values must resolve to colors usable by CSS relative-color functions and",
            dom("code", null, "color-mix()"),
            ":",
          ),
          dom(
            "div",
            { className: "example" },
            dom(
              "div",
              { className: "example-code" },
              dom(CodeBlock, {
                cssClass: "example-css",
                grammarScopeName: "source.css",
                code: dedent`
                    :root {
                      --text-color: hsl(220, 13%, 66%);
                      --base-background-color: hsl(220, 13%, 18%);
                      --accent-indicator-color: hsl(220, 100%, 66%);
                      /* ...the rest of the contract... */
                    }
                  `,
              }),
            ),
          ),
          dom(
            "p",
            null,
            "Set theme inputs on ",
            dom("code", null, ":root"),
            ". Derived values that refer to other variables resolve there; changing an input only within a descendant does not recompute an inherited derived value. Editor typography comes from the editor's settings on",
            dom("code", null, "lumine-workspace"),
            ".",
          ),
          dom("h3", null, "One package, several themes"),
          dom(
            "p",
            null,
            "A single package can ship several selectable themes with a ",
            dom("code", null, "themes"),
            " array in its ",
            dom("code", null, "package.json"),
            ". Each entry names the theme, its type, and the directory holding its styles (a list of directories may be given to share a common base):",
          ),
          dom(
            "div",
            { className: "example" },
            dom(
              "div",
              { className: "example-code" },
              dom(CodeBlock, {
                cssClass: "example-css",
                grammarScopeName: "source.json",
                code: dedent`
                    {
                      "name": "one-theme",
                      "themes": [
                        { "name": "one-day-ui", "theme": "ui", "styles": ["styles/ui", "styles/day-ui"] },
                        { "name": "one-day-syntax", "theme": "syntax", "styles": ["styles/syntax", "styles/day-syntax"] },
                        { "name": "one-night-ui", "theme": "ui", "styles": ["styles/ui", "styles/night-ui"] },
                        { "name": "one-night-syntax", "theme": "syntax", "styles": ["styles/syntax", "styles/night-syntax"] }
                      ]
                    }
                  `,
              }),
            ),
          ),
          dom(
            "p",
            null,
            "A single-theme package instead uses a top-level ",
            dom("code", null, '"theme": "ui"'),
            " (or",
            " ",
            dom("code", null, '"syntax"'),
            ") and puts its stylesheets in ",
            dom("code", null, "styles/"),
            ". Every stylesheet of a syntax theme receives editor-context metadata, but that metadata does not rewrite its selectors. Define palette variables on ",
            dom("code", null, ":root"),
            " and scope highlighting rules explicitly under ",
            dom("code", null, "lumine-text-editor"),
            ". File names are free — split the rules across as many as reads well, and number them, since they load in name order and later rules win.",
          ),
          dom(
            "p",
            null,
            "Keep palette declarations in ",
            dom("code", null, "variables.css"),
            " so core can identify them; it warns when this file is absent. Variables the active theme pair does not define use core's fallback values. A theme that changes only part of another palette can inherit its styles with a package-qualified ",
            dom("code", null, "extends"),
            " glob. The inherited styles load before the theme's own files.",
          ),
          dom(
            "div",
            { className: "example" },
            dom(
              "div",
              { className: "example-code" },
              dom(CodeBlock, {
                cssClass: "example-json",
                grammarScopeName: "source.json",
                code: dedent`
                    {
                      "name": "custom-theme",
                      "themes": [{
                        "name": "custom-ui",
                        "theme": "ui",
                        "extends": "one-theme::styles/ui/**/*.css",
                        "styles": ["styles/custom-ui"]
                      }]
                    }
                  `,
              }),
            ),
          ),
        ),
        dom(
          StyleguideSection,
          { onDidInitialize: this.didInitializeSection.bind(this), name: "icons", title: "Icons" },
          dom("p", null, "Use the bundled icons beside labels, in buttons and in lists."),
          dom(
            "p",
            null,
            "Add ",
            dom("code", null, "icon"),
            " and ",
            dom("code", null, "icon-<name>"),
            " to the element's classes. Symbol icons describe the kinds of entries in a code outline.",
          ),
          this.renderIconGallery(
            "Octicons",
            ICON_NAMES.filter((name) => !name.startsWith("type-")),
          ),
          this.renderIconGallery(
            "Symbol icons",
            ICON_NAMES.filter((name) => name.startsWith("type-")),
          ),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "inputs",
            title: "Inputs",
          },
          dom("p", null, "Various inputs and controls."),
          dom("h3", null, "Text Inputs"),
          this.renderExampleHTML(dedent`
              <input class='input-text' type='text' placeholder='Text' aria-label='Example text'>
              <input class='input-search' type='search' placeholder='Search' aria-label='Example search'>
              <textarea class='input-textarea' placeholder='Text Area' aria-label='Example multiline text'></textarea>
              <input class='input-text' type='text' value='Read-only text' readonly aria-label='Read-only example'>
              <input class='input-text' type='text' value='Disabled text' disabled aria-label='Disabled example'>
            `),
          dom("h3", null, "Controls"),
          this.renderExampleHTML(dedent`
              <form>
                <label class='input-label'><input class='input-radio' type='radio' name='radio'> Radio</label>
                <label class='input-label'><input class='input-radio' type='radio' name='radio' checked> Selected Radio</label>
                <label class='input-label'><input class='input-checkbox' type='checkbox' checked> Checkbox</label>
                <label class='input-label'><input class='input-checkbox' type='checkbox' disabled> Disabled Checkbox</label>
                <label class='input-label'><input class='input-toggle' type='checkbox' checked> Toggle</label>
                <input class='input-range' type='range' aria-label='Example range'>
              </form>
            `),
          dom("h3", null, "Misc"),
          this.renderExampleHTML(dedent`
              <input class='input-color' type='color' value='#FF85FF' aria-label='Example color'>
              <input class='input-number' type='number' min='1' max='10' placeholder='1-10' aria-label='Example number'>
            `),
          dom(SelectBoxExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
        ),
        dom(
          StyleguideSection,
          { onDidInitialize: this.didInitializeSection.bind(this), name: "text", title: "Text" },
          dom("p", null, "There are a number of text classes."),
          dom("h3", null, "text-* classes"),
          this.renderExampleHTML(dedent`
              <div class='text-smaller'>Smaller text</div>
              <div>Normal text</div>
              <div class='text-subtle'>Subtle text</div>
              <div class='text-primary'>Primary text</div>
              <div class='text-highlight'>Highlighted text</div>
              <div class='text-info'>Info text</div>
              <div class='text-success'>Success text</div>
              <div class='text-warning'>Warning text</div>
              <div class='text-error'>Error text</div>
              <div>Character <span class='character-match'>match</span></div>
            `),
          dom("h3", null, "highlight-* classes"),
          this.renderExampleHTML(dedent`
              <span class='inline-block'>Normal</span>
              <span class='inline-block highlight'>Highlighted</span>
              <span class='inline-block highlight-info'>Info</span>
              <span class='inline-block highlight-success'>Success</span>
              <span class='inline-block highlight-warning'>Warning</span>
              <span class='inline-block highlight-error'>Error</span>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "layout",
            title: "Layout",
          },
          dom("p", null, "A few things that might be useful for general layout."),
          dom("h3", null, ".block"),
          dom("p", null, "Sometimes you need to separate components vertically. Say in a form."),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <label>You might want to type something here.</label>
                <lumine-text-editor mini>Something you typed.</lumine-text-editor>
              </div>
              <div class='block'>
                <label class='icon icon-file-directory'>Another field with an icon</label>
                <lumine-text-editor mini>Something else you typed.</lumine-text-editor>
              </div>
              <div class='block'>
                <button class='btn'>Do it</button>
              </div>
            `),
          dom("h3", null, ".inline-block"),
          dom("p", null, "Sometimes you need to separate components horizontally."),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <button class='inline-block btn'>Do it</button>
                <button class='inline-block btn'>Another</button>
                <button class='inline-block btn'>More</button>
              </div>
            `),
          dom("h3", null, ".inline-block-tight"),
          dom("p", null, "You might want things to be a little closer to each other."),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <button class='inline-block-tight btn'>Do it</button>
                <button class='inline-block-tight btn'>Another</button>
                <button class='inline-block-tight btn'>More</button>
              </div>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "git",
            title: "Git Status",
          },
          dom("p", null, "Often we need git related classes to specify status."),
          dom("h3", null, "status-* classes"),
          this.renderExampleHTML(dedent`
              <div class='status-ignored'>Ignored</div>
              <div class='status-added'>Added</div>
              <div class='status-modified'>Modified</div>
              <div class='status-removed'>Removed</div>
              <div class='status-renamed'>Renamed</div>
            `),
          dom("h3", null, "status-* classes with related icons"),
          this.renderExampleHTML(dedent`
              <span class='inline-block status-ignored icon icon-diff-ignored'></span>
              <span class='inline-block status-added icon icon-diff-added'></span>
              <span class='inline-block status-modified icon icon-diff-modified'></span>
              <span class='inline-block status-removed icon icon-diff-removed'></span>
              <span class='inline-block status-renamed icon icon-diff-renamed'></span>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "category-colors",
            title: "Category colors",
          },
          dom("p", null, "Category colors distinguish related items in multicolor indicators."),
          dom("h3", null, "ui-site-* classes"),
          dom(
            "p",
            null,
            "These classes only set the background color, no other styles. You can also use the CSS custom properties ",
            dom("code", null, "var(--ui-site-color-#)"),
            " in your packages where",
            " ",
            dom("code", null, "#"),
            " is a number between 1 and 5.",
          ),
          dom("p", null, "The active theme supplies all five colors."),
          this.renderExampleHTML(dedent`
              <div class='block ui-site-1'></div>
              <div class='block ui-site-2'></div>
              <div class='block ui-site-3'></div>
              <div class='block ui-site-4'></div>
              <div class='block ui-site-5'></div>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "badges",
            title: "Badges",
          },
          dom("p", null, "Badges are typically used to show numbers."),
          dom("h3", null, "Standalone badges"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <span class='badge'>0</span>
                <span class='badge'>8</span>
                <span class='badge'>27</span>
                <span class='badge'>450</span>
                <span class='badge'>2869</span>
              </div>
            `),
          dom("h3", null, "Colored badges"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <span class='badge badge-info'>78</span>
                <span class='badge badge-success'>3</span>
                <span class='badge badge-warning'>14</span>
                <span class='badge badge-error'>1845</span>
              </div>
            `),
          dom("h3", null, "Badge sizes"),
          dom(
            "p",
            null,
            "By default the ",
            dom("code", null, "--ui-font-size"),
            " variable from themes is used. Additionally there are also 3 predefined sizes.",
          ),
          this.renderExampleHTML(dedent`
              <div class='block'>Large <span class='badge badge-large'>8</span></div>
              <div class='block'>Medium <span class='badge badge-medium'>2</span></div>
              <div class='block'>Small <span class='badge badge-small'>7</span></div>
            `),
          dom(
            "p",
            null,
            "If you like the size change depending on the parent, use the",
            " ",
            dom("code", null, "badge-flexible"),
            " class. Note: Best used for larger sizes. For smaller sizes it could cause the number to be mis-aligned by a pixel.",
          ),
          this.renderExampleHTML(dedent`
              <h1 class='block'>Heading <span class='badge badge-flexible'>1</span></h1>
              <h2 class='block'>Heading <span class='badge badge-flexible'>2</span></h2>
              <h3 class='block'>Heading <span class='badge badge-flexible'>3</span></h3>
            `),
          dom("h3", null, "Icon Badges"),
          dom("p", null, "See the icons section to get an overview of all Octicons."),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <span class='badge icon icon-gear'>4</span>
                <span class='badge badge-info icon icon-cloud-download'>13</span>
                <span class='badge badge-success icon icon-octoface'>5</span>
              </div>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "buttons",
            title: "Buttons",
          },
          dom(
            "p",
            null,
            "Use buttons for actions, with a selected or disabled state where appropriate.",
          ),
          dom("h3", null, "Standalone buttons"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <button class='btn'>Button</button>
              </div>
              <div class='block'>
                <button class='btn btn-xs'>Extra Small Button</button>
              </div>
              <div class='block'>
                <button class='btn btn-sm'>Small Button</button>
              </div>
              <div class='block'>
                <button class='btn btn-lg'>Large Button</button>
              </div>
              <div class='block'>
                <button class='btn' disabled>Disabled Button</button>
              </div>
            `),
          dom("h3", null, "Colored buttons"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <button class='btn btn-primary inline-block-tight'>Primary</button>
                <button class='btn btn-primary selected inline-block-tight'>Selected Primary</button>
              </div>

              <div class='block'>
                <button class='btn btn-info inline-block-tight'>Info</button>
                <button class='btn btn-info selected inline-block-tight'>Selected Info</button>
              </div>

              <div class='block'>
                <button class='btn btn-success inline-block-tight'>Success</button>
                <button class='btn btn-success selected inline-block-tight'>Selected Success</button>
              </div>

              <div class='block'>
                <button class='btn btn-warning inline-block-tight'>Warning</button>
                <button class='btn btn-warning selected inline-block-tight'>Selected Warning</button>
              </div>

              <div class='block'>
                <button class='btn btn-error inline-block-tight'>Error</button>
                <button class='btn btn-error selected inline-block-tight'>Selected Error</button>
              </div>
            `),
          dom("h3", null, "Icon buttons"),
          dom("p", null, "Add an icon before the button's label."),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <button class='btn icon icon-gear inline-block-tight'>Settings</button>
                <button class='btn btn-primary icon icon-cloud-download inline-block-tight'>Install</button>
                <button class='btn btn-error icon icon-octoface inline-block-tight'>Danger</button>
              </div>
            `),
          dom("h3", null, "Button Groups"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <div>Normal size</div>
                <div class='btn-group'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div>Extra Small</div>
                <div class='btn-group btn-group-xs'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div>Small</div>
                <div class='btn-group btn-group-sm'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div>Large</div>
                <div class='btn-group btn-group-lg'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>
            `),
          dom("h3", null, "Button Toolbars"),
          this.renderExampleHTML(dedent`
              <div class='btn-toolbar'>
                <div class='btn-group'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>

                <div class='btn-group'>
                  <button class='btn'>Four</button>
                  <button class='btn'>Five</button>
                </div>

                <button class='btn'>Six</button>
                <button class='btn'>Seven</button>
              </div>
            `),
          dom("h3", null, "Selected buttons"),
          dom(
            "p",
            null,
            "Buttons can be marked selected by adding a ",
            dom("code", null, ".selected"),
            " class. Useful for toggle groups.",
          ),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <div class='btn-group'>
                  <button class='btn selected'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div class='btn-group'>
                  <button class='btn'>One</button>
                  <button class='btn selected'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div class='btn-group'>
                  <button class='btn'>One</button>
                  <button class='btn'>Two</button>
                  <button class='btn selected'>Three</button>
                </div>
              </div>

              <div class='block'>
                <div class='btn-group'>
                  <button class='btn selected'>One</button>
                  <button class='btn selected'>Two</button>
                  <button class='btn'>Three</button>
                </div>
              </div>
            `),
        ),
        dom(
          StyleguideSection,
          { onDidInitialize: this.didInitializeSection.bind(this), name: "panel", title: "Panels" },
          dom("p", null, "A container attached to some side of the Lumine UI."),
          this.renderExampleHTML(dedent`
              <lumine-panel>
                Some content
              </lumine-panel>
            `),
          dom("h3", null, "Inset Panel"),
          dom("p", null, "Use an inset panel to group related content within a panel."),
          this.renderExampleHTML(dedent`
              <lumine-panel class='padded'>
                <div class="inset-panel padded">Some inset content</div>
              </lumine-panel>
            `),
          dom("h3", null, "With a heading"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='padded'>
                <div class="inset-panel">
                  <div class="panel-heading">An inset-panel heading</div>
                  <div class="panel-body padded">Some Content</div>
                </div>
              </lumine-panel>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "list-group",
            title: "List Group",
          },
          dom("p", null, "Use for anything that requires a list."),
          this.renderExampleHTML(dedent`
              <ul class='list-group'>
                <li class='list-item'><span>Normal item</span></li>
                <li class='list-item selected'><span>This is the Selected item</span></li>
                <li class='list-item text-subtle'><span>Subtle</span></li>
                <li class='list-item text-info'><span>Info</span></li>
                <li class='list-item text-success'><span>Success</span></li>
                <li class='list-item text-warning'><span>Warning</span></li>
                <li class='list-item text-error'><span>Error</span></li>
              </ul>
            `),
          dom("h3", null, "With icons"),
          this.renderExampleHTML(dedent`
              <ul class='list-group'>
                <li class='list-item'>
                  <span class='icon icon-file-directory'>Using a span with an icon</span>
                </li>
                <li class='list-item'>
                  <i class='icon icon-file-directory'></i>
                  <span>With .icon-file-directory using &lt;i&gt; tags</span>
                </li>
                <li class='list-item selected'>
                  <span class='icon icon-file-directory'>Selected with .icon-file-directory</span>
                </li>
                <li class='list-item'>
                  <span class='no-icon'>With .no-icon</span>
                </li>
                <li class='list-item'>
                  <span class='icon icon-file-text'>With icon-file-text</span>
                </li>
                <li class='list-item'>
                  <span class='icon icon-file-media'>With icon-file-media</span>
                </li>
                <li class='list-item'>
                  <span class='icon icon-file-symlink-file'>With icon-file-symlink-file</span>
                </li>
                <li class='list-item'>
                  <span class='icon icon-file-submodule'>With icon-file-submodule</span>
                </li>
                <li class='list-item'>
                  <span class='icon icon-book'>With icon-book</span>
                </li>
              </ul>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "data-table",
            title: "Data Table",
          },
          dom(
            "p",
            null,
            "Use ",
            dom("code", null, ".data-table"),
            " for compact lists with columns. Core supplies typography, spacing, horizontal separators and interaction states through",
            " ",
            dom("code", null, "--data-grid-*"),
            " and ",
            dom("code", null, "--ui-*"),
            " variables. Packages own the columns, data and comparators. Hover and row-state feedback is immediate, matching the standard lists and buttons.",
          ),
          dom(
            "p",
            null,
            "Sortable headers use a native ",
            dom("code", null, ".data-table-sort.native-key-bindings"),
            " button inside ",
            dom("code", null, 'th[scope="col"]'),
            ". Set ",
            dom("code", null, "aria-sort"),
            " to ",
            dom("code", null, "none"),
            ",",
            " ",
            dom("code", null, "ascending"),
            " or ",
            dom("code", null, "descending"),
            "; core draws the arrow. Leave unsortable headers as plain cells. Wrap the label in",
            " ",
            dom("code", null, ".data-table-sort-label"),
            "to preserve room for the arrow. Click Name or Duration below to change the order.",
          ),
          dom(DataTableExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
          dom(
            "p",
            null,
            "Rows use ",
            dom("code", null, ".data-table-row"),
            ". ",
            dom("code", null, ".current"),
            " marks the current row; native row focus or ",
            dom("code", null, ".focused"),
            " shows its keyboard outline while the table has focus. Add ",
            dom("code", null, ".data-table-container"),
            " only when an outer wrapper owns focus. Set ",
            dom("code", null, "--data-table-row-tint"),
            " for a status color. Use ordinary",
            " ",
            dom("code", null, ".btn"),
            " controls for row actions, or",
            " ",
            dom("code", null, ".btn-link.data-table-action.native-key-bindings"),
            " for an inline action. Rows, sortable headers and action buttons use the default arrow cursor; navigation links retain the pointer and disabled buttons retain their disabled cursor. A context menu retains its source row's hover until it closes, independently of selection.",
          ),
          dom(
            "p",
            null,
            "Group a sortable heading and its trailing actions in",
            " ",
            dom("code", null, ".data-table-header-controls"),
            ". A native",
            " ",
            dom("code", null, ".data-table-header-action.native-key-bindings"),
            " button uses the same compact, square-edged style as Diagnostics, with theme colors for hover, focus and disabled states.",
          ),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "list-tree",
            title: "List Tree",
          },
          dom(
            "p",
            null,
            "A ",
            dom("code", null, ".list-tree"),
            " is a special case of ",
            dom("code", null, ".list-group"),
            ".",
          ),
          this.renderExampleHTML(dedent`
              <ul class='list-tree'>
                <li class='list-nested-item'>
                  <div class='list-item'>
                    <span class='icon icon-file-directory'>A Directory</span>
                  </div>

                  <ul class='list-tree'>
                    <li class='list-nested-item'>
                      <div class='list-item'>
                        <span class='icon icon-file-directory'>Nested Directory</span>
                      </div>

                      <ul class='list-tree'>
                        <li class='list-item'>
                          <span class='icon icon-file-text'>File one</span>
                        </li>
                      </ul>
                    </li>

                    <li class='list-nested-item'>
                      <div class='list-item'>
                        <span class='icon icon-file-directory'>Another Nested Directory</span>
                      </div>

                      <ul class='list-tree'>
                        <li class='list-item'>
                          <span class='icon icon-file-text'>File one</span>
                        </li>
                      </ul>
                    </li>

                    <li class='list-item'>
                      <span class='icon icon-file-text'>File one</span>
                    </li>

                    <li class='list-item selected'>
                      <span class='icon icon-file-text'>File three .selected!</span>
                    </li>
                  </ul>
                </li>

                <li class='list-item'>
                  <span class='icon icon-file-text'>.icon-file-text</span>
                </li>

                <li class='list-item'>
                  <span class='icon icon-file-symlink-file'>.icon-file-symlink-file</span>
                </li>
              </ul>
            `),
          dom("h3", null, "With disclosure arrows"),
          dom(
            "p",
            null,
            "Add the class ",
            dom("code", null, ".has-collapsable-children"),
            " to give the children with nested items disclosure arrows.",
          ),
          this.renderExampleHTML(dedent`
              <ul class='list-tree has-collapsable-children'>
                <li class='list-nested-item'>
                  <div class='list-item'>
                    <span class='icon icon-file-directory'>A Directory</span>
                  </div>

                  <ul class='list-tree'>
                    <li class='list-nested-item'>
                      <div class='list-item'>
                        <span class='icon icon-file-directory'>Nested Directory</span>
                      </div>

                      <ul class='list-tree'>
                        <li class='list-item'>
                          <span class='icon icon-file-text'>File one</span>
                        </li>
                      </ul>
                    </li>

                    <li class='list-nested-item collapsed'>
                      <div class='list-item'>
                        <span class='icon icon-file-directory'>Collapsed Nested Directory</span>
                      </div>

                      <ul class='list-tree'>
                        <li class='list-item'>
                          <span class='icon icon-file-text'>File one</span>
                        </li>
                      </ul>
                    </li>

                    <li class='list-item'>
                      <span class='icon icon-file-text'>File one</span>
                    </li>

                    <li class='list-item selected'>
                      <span class='icon icon-file-text'>File three .selected!</span>
                    </li>
                  </ul>
                </li>

                <li class='list-item'>
                  <span class='icon icon-file-text'>.icon-file-text</span>
                </li>

                <li class='list-item'>
                  <span class='icon icon-file-symlink-file'>.icon-file-symlink-file</span>
                </li>
              </ul>
            `),
          dom("h3", null, "With disclosure arrows at only one level."),
          dom(
            "p",
            null,
            "Add the class ",
            dom("code", null, ".has-flat-children"),
            " to sub-",
            dom("code", null, ".list-tree"),
            "s to indicate that the children will not be collapsable.",
          ),
          this.renderExampleHTML(dedent`
              <ul class='list-tree has-collapsable-children '>
                <li class='list-nested-item'>
                  <div class='list-item'>
                    <span class='icon icon-file-text'>This is a collapsable section</span>
                  </div>

                  <ul class='list-tree has-flat-children'>
                    <li class='list-item'>Something is here</li>
                    <li class='list-item selected'>Something selected</li>
                  </ul>
                </li>

                <li class='list-nested-item'>
                  <div class='list-item'>
                    <span class='icon icon-file-directory'>Another collapsable section</span>
                  </div>

                  <ul class='list-tree has-flat-children'>
                    <li class='list-item'>Something is here</li>
                    <li class='list-item'>Something else</li>
                  </ul>
                </li>
              </ul>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "input-dialog",
            title: "Input Dialog",
          },
          dom(
            "p",
            null,
            "Use an input dialog for a prompt with validation and a status line. This inline example uses the same model as a modal hosted by ",
            dom("code", null, "addInputDialog()"),
            ".",
          ),
          dom(InputDialogExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
          dom(
            "p",
            null,
            "Use ",
            dom("code", null, "fields"),
            " for several values. Tab and Shift+Tab move between controls. Confirm to validate the form and receive its named values together.",
          ),
          dom(NamedFieldsExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "select-list",
            title: "Select List",
          },
          dom(
            "p",
            null,
            "This is how you will typically specify a ",
            dom("code", null, ".select-list"),
            ".",
          ),
          dom(ExampleSelectListView, { onDidInitialize: this.didInitializeExample.bind(this) }),
          dom(
            "p",
            null,
            "The list items have many options you can use, and shows you how they will display.",
          ),
          dom("h3", null, "Basic example with one item selected"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group'>
                    <li class='selected'>one</li>
                    <li>two</li>
                    <li>three</li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Single line with icons"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group'>
                    <li class='selected'>
                      <div class='status status-added icon icon-diff-added'></div>
                      <div class='icon icon-file-text'>Some file</div>
                    </li>

                    <li>
                      <div class='status status-modified icon icon-diff-modified'></div>
                      <div class='icon icon-file-text'>Another file</div>
                    </li>

                    <li>
                      <div class='status status-removed icon icon-diff-removed'></div>
                      <div class='icon icon-file-text'>Yet another file</div>
                    </li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Trailing details and separators"),
          dom(
            "p",
            null,
            "Place secondary details in a ",
            dom("code", null, "trailing-block"),
            " within the primary line. A separator is a non-interactive list row with ",
            dom("code", null, "role='separator'"),
            ".",
          ),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group'>
                    <li class='selected'>
                      <div class='primary-line'>
                        <div class='trailing-block'><span class='badge'>3</span><kbd class='key-binding'>Enter</kbd></div>
                        <span class='icon icon-file-text'>Some file</span>
                      </div>
                    </li>
                    <li class='select-list-separator' role='separator'></li>
                    <li>
                      <div class='primary-line'>
                        <div class='trailing-block'><span class='text-subtle'>Details</span><kbd class='key-binding'>Tab</kbd></div>
                        <span class='icon icon-file-text'>Another file</span>
                      </div>
                    </li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Multiple lines with no icons"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group'>
                    <li class='two-lines'>
                      <div class='primary-line'>Primary line</div>
                      <div class='secondary-line'>Secondary line</div>
                    </li>

                    <li class='two-lines selected'>
                      <div class='primary-line'>A thing</div>
                      <div class='secondary-line'>Description of the thing</div>
                    </li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Multiple lines with icons"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group'>
                    <li class='two-lines'>
                      <div class='status status-added icon icon-diff-added'></div>
                      <div class='primary-line icon icon-file-text'>Primary line</div>
                      <div class='secondary-line no-icon'>Secondary line</div>
                    </li>

                    <li class='two-lines selected'>
                      <div class='status status-modified icon icon-diff-modified'></div>
                      <div class='primary-line icon icon-file-symlink-file'>A thing</div>
                      <div class='secondary-line no-icon'>Description of the thing</div>
                    </li>

                    <li class='two-lines'>
                      <div class='status status-renamed icon icon-diff-renamed'></div>
                      <div class='primary-line icon icon-file-symlink-file'>A thing</div>
                      <div class='secondary-line no-icon'>Description of the thing</div>
                    </li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Using mark-active class to indicate the active item"),
          dom(
            "p",
            null,
            "A selected row is the current navigation target; an active row marks an item already in use. The ",
            dom("code", null, "auto-selected"),
            " class marks a selection suggested by the list.",
          ),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list'>
                  <ol class='list-group mark-active'>
                    <li class='selected'>Selected &mdash; user is arrowing through the list.</li>
                    <li class='active'>This is the active item</li>
                    <li class='selected active'>Selected and active</li>
                    <li class='selected auto-selected'>Suggested selection</li>
                  </ol>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Error messages"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list input-dialog'>
                  <lumine-text-editor mini>I searched for this</lumine-text-editor>
                  <div class='message-line status-message text-error' role='alert'>No matching items.</div>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Information messages"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list input-dialog'>
                  <lumine-text-editor mini placeholder-text='Search items'></lumine-text-editor>
                  <div class='message-line info-message' role='status'>Choose a matching item.</div>
                </div>
              </lumine-panel>
            `),
          dom("h3", null, "Loading message"),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal'>
                <div class='select-list input-dialog'>
                  <lumine-text-editor mini>User input</lumine-text-editor>
                  <div class='message-line loading' role='status'>
                    <span class='loading loading-spinner-tiny'></span>
                    <span class='loading-message'>Loading results…</span>
                    <span class='badge'>1234</span>
                  </div>
                </div>
              </lumine-panel>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "popover-list",
            title: "Popover List",
          },
          dom(
            "p",
            null,
            "A ",
            dom("code", null, ".popover-list"),
            " is a ",
            dom("code", null, ".select-list"),
            " that is meant to popover the code for something like autocomplete.",
          ),
          dom("h3", null, "Basic example with one item selected"),
          this.renderExampleHTML(dedent`
              <div class='select-list popover-list'>
                <lumine-text-editor mini>'User types here..'</lumine-text-editor>
                <ol class='list-group'>
                  <li class='selected'>one</li>
                  <li>two</li>
                  <li>three</li>
                </ol>
              </div>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "modal-panel",
            title: "Modals",
          },
          dom(
            "p",
            null,
            "Use ",
            dom("code", null, "addInputDialog()"),
            " for prompts and named text or choice fields. For custom controls, use ",
            dom("code", null, "dialog-form"),
            " inside a modal with",
            " ",
            dom("code", null, "dialog-panel"),
            ". The shared layout supplies field spacing, status and actions. Use mini editors for text and place Cancel before the primary action on every platform.",
          ),
          this.renderExampleHTML(dedent`
              <lumine-panel class='modal dialog-panel'>
                <div class='dialog-form' role='dialog' aria-label='Create item'>
                  <header class='dialog-header'>
                    <h1 class='dialog-title'>Create item</h1>
                  </header>
                  <div class='dialog-body'>
                    <div class='dialog-field'>
                      <span class='dialog-label'>Name</span>
                      <lumine-text-editor mini aria-label='Name' placeholder-text='Example name'></lumine-text-editor>
                    </div>
                    <div class='dialog-field'>
                      <span class='dialog-label'>Location</span>
                      <lumine-text-editor mini aria-label='Location' placeholder-text='Project directory'></lumine-text-editor>
                    </div>
                  </div>
                  <p class='dialog-description'>Choose a name and a location for the new item.</p>
                  <footer class='dialog-actions'>
                    <button class='btn' type='button'>Cancel</button>
                    <button class='btn btn-primary' type='button'>Create</button>
                  </footer>
                </div>
              </lumine-panel>
            `),
        ),
        dom(
          StyleguideSection,
          { onDidInitialize: this.didInitializeSection.bind(this), name: "menus", title: "Menus" },
          dom(
            "p",
            null,
            "Use ",
            dom("code", null, "lumine.menu.showPopup()"),
            " for a command menu anchored to a control. The popup follows the active theme and supports keyboard navigation.",
          ),
          dom(MenuExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "tooltips",
            title: "Tooltips",
          },
          dom(
            "p",
            null,
            "Register a tooltip with ",
            dom("code", null, "lumine.tooltips.add()"),
            " and dispose it when its control is removed. Use ",
            dom("code", null, "keyBindingCommand"),
            " and",
            " ",
            dom("code", null, "keyBindingTarget"),
            "to show the control's shortcut. ",
            dom("code", null, "addComposite()"),
            " displays several entries together.",
          ),
          dom(TooltipExample, { onDidInitialize: this.didInitializeExample.bind(this) }),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "error-messages",
            title: "Messages",
          },
          dom(
            "p",
            null,
            "Use to convey info to the user when something happens. See ",
            dom("code", null, "search-panel"),
            "for an example.",
          ),
          dom("h3", null, "Error messages"),
          this.renderExampleHTML(dedent`
              <ul class='error-messages block'>
                <li>This is an error!</li>
                <li>And another</li>
              </ul>
            `),
          dom("h3", null, "Info messages"),
          this.renderExampleHTML(dedent`
              <ul class='info-messages block'>
                <li>Info line</li>
                <li>Another info line</li>
              </ul>
            `),
          dom("h3", null, "Background Messages"),
          dom(
            "p",
            null,
            "Subtle background messages for panes. Use for cases when there are no results.",
          ),
          this.renderExampleHTML(dedent`
              <ul class='background-message'>
                <li>No Results</li>
              </ul>
            `),
          dom(
            "p",
            null,
            "Put a panel's empty body in ",
            dom("code", null, ".panel-empty-state"),
            ", below its toolbar or table header. The shared layout centers and wraps the message, stacks multiple lines vertically and lets input pass through the decorative text. Preserve distinct messages for an empty list and a filter with no matches; loading and error states keep their own feedback.",
          ),
          this.renderExampleHTML(dedent`
              <div class='panel-empty-state' style='min-height: 12em'>
                <background-tips>
                  <ul class='background-message centered'>
                    <li>No results</li>
                  </ul>
                </background-tips>
              </div>
            `),
        ),
        dom(
          StyleguideSection,
          {
            onDidInitialize: this.didInitializeSection.bind(this),
            name: "progress",
            title: "Loading/Progress",
          },
          dom("h3", null, "Progress Bars"),
          this.renderExampleHTML(dedent`
              <div class='block'>
                <progress class='inline-block'></progress>
                <span class='inline-block'>Indeterminate</span>
              </div>

              <div class='block'>
                <progress class='inline-block' max='100' value='25'></progress>
                <span class='inline-block'>At 25%</span>
              </div>

              <div class='block'>
                <progress class='inline-block' max='100' value='50'></progress>
                <span class='inline-block'>At 50%</span>
              </div>

              <div class='block'>
                <progress class='inline-block' max='100' value='75'></progress>
                <span class='inline-block'>At 75%</span>
              </div>

              <div class='block'>
                <progress class='inline-block' max='100' value='100'></progress>
                <span class='inline-block'>At 100%</span>
              </div>
            `),
          dom("h3", null, "Loading Spinners"),
          this.renderExampleHTML(dedent`
              <span class='loading loading-spinner-tiny inline-block'></span>
              <span class='loading loading-spinner-small inline-block'></span>
              <span class='loading loading-spinner-medium inline-block'></span>
              <span class='loading loading-spinner-large inline-block'></span>
            `),
        ),
      ),
    );
  }

  renderExampleHTML(html) {
    return dom(HTMLExample, { html: html });
  }

  renderIconGallery(title, names) {
    return [
      dom("h3", null, title),
      dom(
        "div",
        { className: "example" },
        dom(
          "div",
          { className: "example-rendered icon-gallery", attributes: { "data-scroll-wheel": "" } },
          names.map((name) => dom("span", { className: `icon icon-${name}` }, name)),
        ),
      ),
    ];
  }

  renderVariableGroups() {
    return [
      ["Colors", "variable-colors", (variable) => variable.type === "color"],
      ["Other variables", "variable-values", (variable) => variable.type !== "color"],
    ].map(([title, tableClass, matches]) => {
      const groups = new Map();
      for (const variable of this.themeVariables.filter(matches)) {
        const group =
          tableClass === "variable-values" && variable.group === "Component colors"
            ? "Components"
            : variable.group;
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(variable);
      }
      return [
        dom("h3", null, title),
        Array.from(groups, ([group, variables]) => [
          dom("h4", null, group),
          this.renderVars(variables, tableClass),
        ]),
      ];
    });
  }

  renderVars(variables, tableClass) {
    return dom(
      "div",
      { className: "example" },
      dom(
        "div",
        { className: `example-rendered ${tableClass}`, attributes: { "data-scroll-wheel": "" } },
        variables.map((variable) =>
          dom(
            "div",
            {
              className: "variable-row",
              dataset: { var: variable.name, type: variable.type, scope: variable.scope },
              style: `--swatch: var(--${variable.name})`,
            },
            dom("code", null, "--", variable.name),
            dom("span", { className: "is-description" }, variable.description),
          ),
        ),
      ),
    );
  }

  // The section keeps its rows once expanded. Its probes can be reused across
  // theme changes because their var() references resolve on each attachment.
  createVariableMeasurements(document) {
    const rows = this.refs.variables.element.querySelectorAll("[data-var]");
    if (!rows.length) return null;

    const probes = document.createElement("div");
    probes.style.cssText = "display:contents;visibility:hidden;pointer-events:none";
    const measurements = Array.from(rows, (row) => {
      const { var: name, type } = row.dataset;
      const property = VARIABLE_PROPERTIES[type];
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;display:block";
      if (type === "line-height") probe.style.fontSize = "var(--editor-font-size)";
      if (property) probe.style[property] = `var(--${name})`;
      probes.appendChild(probe);
      return { row, name, property, probe };
    });
    return { probes, measurements };
  }

  // Keep the probes outside the collapsible section and read every value
  // before changing any labels to avoid a layout pass per width.
  updateResolvedValues() {
    const container = this.element;
    if (this.destroyed || !container?.isConnected) return;
    const document = container.ownerDocument;
    const owner = document.defaultView;
    if (!owner) return;
    if (this.variableMeasurements?.probes.ownerDocument !== document)
      this.variableMeasurements = this.createVariableMeasurements(document);
    if (!this.variableMeasurements) return;
    const { probes, measurements } = this.variableMeasurements;
    container.appendChild(probes);
    try {
      for (const measurement of measurements) {
        const { name, property, probe } = measurement;
        const style = owner.getComputedStyle(probe);
        measurement.value = property ? style[property] : style.getPropertyValue(`--${name}`).trim();
      }
    } finally {
      probes.remove();
    }

    for (const { row, value } of measurements) {
      let label = row.querySelector(":scope > .is-value");
      if (!label) {
        label = document.createElement("span");
        label.className = "is-value";
        row.insertBefore(label, row.querySelector(":scope > .is-description"));
      }
      if (label.textContent !== value) label.textContent = value;
    }
  }

  didInitializeSection(section) {
    this.sections.push(section);
  }

  didInitializeExample(example) {
    if (this.destroyed) return example.destroy();
    this.examples.add(example);
  }
};
