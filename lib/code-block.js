const { TextEditor } = require("lumine");
const SourcePreparation = require("./source-preparation");

module.exports = class CodeBlock {
  constructor(props) {
    this.destroyed = false;
    this.grammarSubscription = null;
    this.editor = new TextEditor({
      readOnly: true,
      keyboardInputEnabled: false,
      softWrapped: true,
      softWrapMinColumn: 0,
      softWrapMaxColumn: 0,
      showInvisibles: false,
    });
    this.element = document.createElement("div");
    const source = this.editor.getElement();
    this.source = source;
    const viewport = document.createElement("div");
    viewport.className = "example-source-editor";
    viewport.appendChild(source);
    this.element.appendChild(viewport);
    this.attachSubscription = source.onDidAttach(() => {
      this.preparation = SourcePreparation.add(this);
      if (this.preparation && !source.isVisible()) {
        this.element.dataset.sourcePreview = this.editor.getText();
        this.element.addEventListener("mousedown", this.pressPreview, true);
        this.element.addEventListener("pointermove", this.approachSource);
        this.element.addEventListener("focusin", this.revealSource);
      }
    });
    this.detachSubscription = source.onDidDetach(() => this.cancelPreparation());
    this.editor.onDidDestroy(() => this.destroy());
    this.update(props);
  }

  update({ cssClass = "", code = "", grammarScopeName = null }) {
    if (this.destroyed) return;
    this.editor.setText(code, { bypassReadOnly: true });
    this.element.className = cssClass;
    if (this.element.hasAttribute("data-source-preview")) this.element.dataset.sourcePreview = code;
    if (grammarScopeName !== this.grammarScopeName) {
      this.setGrammarScopeName(grammarScopeName);
    }
  }

  setGrammarScopeName(scopeName) {
    this.grammarSubscription?.dispose();
    this.grammarSubscription = null;
    this.grammarScopeName = scopeName;
    if (scopeName && lumine.grammars.assignLanguageMode(this.editor, scopeName)) return;
    if (!lumine.grammars.assignLanguageMode(this.editor, "text.plain")) {
      lumine.grammars.assignLanguageMode(this.editor, null);
    }
    if (!scopeName) return;

    // Own the wait so changing examples or destroying the view can cancel it.
    // A later view must check the registry again after a language package reload.
    this.grammarSubscription = lumine.grammars.onDidAddGrammar((grammar) => {
      if (this.destroyed || scopeName !== this.grammarScopeName) return;
      if (grammar?.scopeName !== scopeName) return;
      if (!lumine.grammars.assignLanguageMode(this.editor, scopeName)) return;
      this.grammarSubscription?.dispose();
      this.grammarSubscription = null;
    });
  }

  approachSource = (event) => {
    // Movement of the document under a stationary pointer is not a request
    // to activate every example passing beneath it.
    if (event.movementX || event.movementY) this.revealSource();
  };

  pressPreview = (event) => {
    if (event.defaultPrevented || this.source.contains(event.target)) return;
    this.revealSource();
    // A click without prior motion still targets the preview. Forward this
    // first press to the real line or gutter so a drag can begin immediately.
    const document = this.element.ownerDocument;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!this.source.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.button === 0) this.source.focus({ preventScroll: true });
    target.dispatchEvent(new document.defaultView.MouseEvent("mousedown", event));
  };

  revealSource = () => {
    this.preparation?.prepare(this);
  };

  cancelPreparation() {
    this.preparation?.remove(this);
    this.preparation = null;
    this.element.removeAttribute("data-source-preview");
    this.element.removeEventListener("mousedown", this.pressPreview, true);
    this.element.removeEventListener("pointermove", this.approachSource);
    this.element.removeEventListener("focusin", this.revealSource);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.attachSubscription.dispose();
    this.detachSubscription.dispose();
    this.cancelPreparation();
    this.grammarSubscription?.dispose();
    this.grammarSubscription = null;
    this.editor.destroy();
    this.element.remove();
  }
};
