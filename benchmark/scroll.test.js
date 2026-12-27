const { it } = require("node:test");
const assert = require("node:assert/strict");

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const percentile = (values, fraction) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

// A second pass alone misses the work done as source examples first appear.
// Keep the document, theme and width identical across both passes.
it(
  "measures first and repeated scrolls through expanded examples",
  { timeout: 60000 },
  async () => {
    for (const name of ["language-text", "language-javascript", "language-html", "language-css"]) {
      await lumine.packages.activatePackage(name);
    }
    const main = (await lumine.packages.activatePackage("styleguide")).mainModule;
    const prototype = customElements.get("lumine-text-editor").prototype;
    const previous = prototype.updatedSynchronously;
    prototype.setUpdatedSynchronously(false);
    let view;
    try {
      view = main.createStyleguideView({ uri: "lumine://styleguide" });
      view.element.style.cssText = "position:fixed;top:0;left:0;width:760px;height:680px";
      globalThis.attachToDOM(view.element);
      await view.expandAll();
      const port = view.refs.content;
      await globalThis.conditionPromise(
        () => port.querySelectorAll(".example-code lumine-text-editor").length > 20,
        "styleguide sources",
      );
      await frame();
      await frame();
      const range = port.scrollHeight - port.clientHeight;
      assert.ok(range > 0);
      for (const pass of ["first", "repeat"]) {
        port.scrollTop = 0;
        await frame();
        await frame();
        const intervals = [];
        let last = await frame();
        for (let i = 1; i <= 96; i++) {
          port.scrollTop = (range * i) / 96;
          const now = await frame();
          intervals.push(now - last);
          last = now;
        }
        assert.ok(port.scrollTop > 0);
        // Every source actually in view must be live once scrolling ends.
        // Leave distant examples untouched, including on the repeated pass.
        const bounds = port.getBoundingClientRect();
        const displayed = Array.from(
          port.querySelectorAll(".example-code lumine-text-editor"),
        ).filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.bottom > bounds.top && rect.top < bounds.bottom && rect.height > 0;
        });
        assert.ok(displayed.length > 0);
        await globalThis.conditionPromise(
          () =>
            !port.querySelector("[data-scroll-preview]") &&
            displayed.every(
              (element) =>
                !element.closest("[data-source-preview]") &&
                element.querySelector(".line:not(.dummy)"),
            ),
          "visible sources and native paint to finish",
          15000,
        );
        assert.ok(Math.abs(port.scrollHeight - port.clientHeight - range) <= 1);
        console.log(
          "STYLEGUIDE_SCROLL=" +
            JSON.stringify({
              pass,
              frames: intervals.length,
              p95: percentile(intervals, 0.95),
              p99: percentile(intervals, 0.99),
              longestFrame: Math.max(...intervals),
              pendingSources: port.querySelectorAll("[data-source-preview]").length,
              over20ms: intervals.filter((ms) => ms > 20).length,
              rangeChange: port.scrollHeight - port.clientHeight - range,
            }),
        );
      }
    } finally {
      await view?.destroy();
      prototype.setUpdatedSynchronously(previous);
    }
  },
);
