const { CompositeDisposable, TextEditor } = require("lumine");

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
    this.source = this.editor.getElement();
    this.element.appendChild(this.source);
    this.subscriptions = new CompositeDisposable(
      this.source.onDidAttach(() => {
        this.requestHighlighting();
        this.prepareLines();
      }),
      this.source.onDidDetach(() => {
        this.stopObservingSize();
        this.editor.requestHighlightingForScreenRows(this, 0, 0);
      }),
      this.editor.onDidChangeGrammar(() => this.requestHighlighting()),
      this.editor.onDidChange((changes) => {
        // A fast scroll can hide an editor again before its colors arrive.
        // Let the native view paint those results even after the first reveal.
        if (changes[0]?.origin === "highlight" && this.source.isConnected)
          this.source.prepareOffscreenLines?.();
      }),
    );
    this.editor.onDidDestroy(() => this.destroy());
    this.update(props);
  }

  update({ cssClass = "", code = "", grammarScopeName = null }) {
    if (this.destroyed) return;
    this.editor.setText(code, { bypassReadOnly: true });
    this.element.className = cssClass;
    if (grammarScopeName !== this.grammarScopeName) {
      this.setGrammarScopeName(grammarScopeName);
    }
    this.requestHighlighting();
  }

  // Keep the entire example requested independently of the editor's viewport.
  requestHighlighting() {
    if (this.source.isConnected)
      this.editor.requestHighlightingForScreenRows(this, 0, this.editor.getScreenLineCount());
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

  // A section can still be collapsed when its editor attaches. Render the
  // real lines and number gutter as soon as the wrapping width is known.
  prepareLines() {
    this.stopObservingSize();
    const source = this.source;
    const owner = source.ownerDocument.defaultView;
    if (!owner || source.isVisible() || !source.prepareOffscreenLines) return;
    const observer = new owner.ResizeObserver(([entry]) => {
      if (this.sizeObserver !== observer || !entry.contentRect.width) return;
      this.stopObservingSize();
      source.prepareOffscreenLines();
    });
    this.sizeObserver = observer;
    observer.observe(source);
  }

  stopObservingSize() {
    this.sizeObserver?.disconnect();
    this.sizeObserver = null;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.subscriptions.dispose();
    this.stopObservingSize();
    this.grammarSubscription?.dispose();
    this.grammarSubscription = null;
    this.editor.destroy();
    this.element.remove();
  }
};
