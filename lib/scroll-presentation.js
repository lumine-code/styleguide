const { Disposable } = require("lumine");

// The first raster of the native resize grip and blurred sample overlays
// can block the GPU for several frames. Keep visible overlays intact and
// leave an active or focused text area alone while the user is resizing it.
module.exports = function trackScrollPresentation(port) {
  let motion;
  let previousTop = 0;

  function restore() {
    if (!motion) return;
    motion.window.clearTimeout(motion.timer);
    for (const element of motion.examples) element.removeAttribute("data-scroll-preview");
    motion = null;
  }

  function scroll() {
    // A queued scroll can arrive after switching tabs. Measuring a skipped
    // preview here would lay out the document underneath the active editor.
    if (port.closest("[data-pane-layout-inactive]")) return restore();
    const window = port.ownerDocument.defaultView;
    if (!window) return;
    const top = port.scrollTop;
    const delta = top - previousTop;
    previousTop = top;
    if (motion && motion.window !== window) restore();
    if (!motion) {
      const bounds = port.getBoundingClientRect();
      const examples = Array.from(
        port.querySelectorAll(
          ".example-rendered :is(.input-textarea, lumine-panel.modal, .popover-list)",
        ),
      ).filter((element) => {
        // Chromium can first paint the native grip when the pointer
        // crosses a textarea that was already on screen.
        if (element.localName === "textarea")
          return element.ownerDocument.activeElement !== element && !element.matches(":active");
        const rect = element.getBoundingClientRect();
        // The scroll event already reports the destination of a thumb jump.
        return (
          rect.height > 0 &&
          (rect.top + delta >= bounds.bottom || rect.bottom + delta <= bounds.top)
        );
      });
      motion = { window, examples };
      for (const element of examples) element.setAttribute("data-scroll-preview", "");
    } else {
      window.clearTimeout(motion.timer);
    }
    motion.timer = window.setTimeout(restore, 100);
  }

  port.addEventListener("scroll", scroll);
  port.addEventListener("pointerdown", restore, true);
  port.addEventListener("focusin", restore);
  return new Disposable(() => {
    port.removeEventListener("scroll", scroll);
    port.removeEventListener("pointerdown", restore, true);
    port.removeEventListener("focusin", restore);
    restore();
  });
};
