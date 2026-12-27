const { it } = require("node:test");
const assert = require("node:assert/strict");

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const hasSyntax = (element) =>
  Boolean(element.querySelector('.line:not(.dummy) [class*="syntax--"] [class*="syntax--"]'));
const percentile = (values, fraction) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

// Measure the renderer's cadence before opening the panel. On a high-refresh
// display even a gap below 20 ms can span several refresh periods.
async function sampleFrameInterval() {
  const intervals = [];
  let previous = await frame();
  for (let i = 0; i < 30; i++) {
    const now = await frame();
    intervals.push(now - previous);
    previous = now;
  }
  return percentile(intervals, 0.5);
}

// A second pass alone misses the work done as source examples first appear.
// Keep the document, theme and width identical across both passes.
it(
  "measures first and repeated scrolls through expanded examples",
  { timeout: 60000 },
  async () => {
    for (const name of [
      "language-text",
      "language-javascript",
      "language-html",
      "language-css",
      "language-json",
    ]) {
      const grammar = await lumine.packages.activatePackage(name);
      await grammar.resourceLoadPromise;
    }
    const main = (await lumine.packages.activatePackage("styleguide")).mainModule;
    const baselineMs = await sampleFrameInterval();
    assert.ok(baselineMs > 0);
    const prototype = customElements.get("lumine-text-editor").prototype;
    const previous = prototype.updatedSynchronously;
    prototype.setUpdatedSynchronously(false);
    let view;
    try {
      view = await main.openStyleguideView({ uri: "lumine://styleguide" });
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
        // Measure each example when it first enters the viewport, before
        // any wait for scrollend or completion of background work.
        const bounds = port.getBoundingClientRect();
        const sources = Array.from(
          port.querySelectorAll(".example-code lumine-text-editor"),
          (element) => {
            const rect = element.getBoundingClientRect();
            return { element, top: rect.top - bounds.top, bottom: rect.bottom - bounds.top };
          },
        );
        const entered = new Set();
        let numbered = 0;
        let colored = 0;
        const intervals = [];
        let last = await frame();
        const start = last;
        for (let i = 1; i <= 96; i++) {
          port.scrollTop = (range * i) / 96;
          const now = await frame();
          intervals.push(now - last);
          last = now;
          const top = port.scrollTop;
          for (const { element, top: start, bottom } of sources) {
            if (entered.has(element) || start >= top + bounds.height || bottom <= top) continue;
            entered.add(element);
            if (
              element.querySelector(".line:not(.dummy)") &&
              element.querySelector(".line-number:not(.dummy)")
            )
              numbered++;
            if (hasSyntax(element)) colored++;
          }
        }
        assert.ok(port.scrollTop > 0);
        assert.equal(entered.size, sources.length);
        assert.equal(numbered, entered.size);
        const coloredAtEnd = sources.filter(({ element }) => hasSyntax(element)).length;
        // Allow a cold parser to finish without scrolling back. Start the
        // repeat pass with every source colored, including those now hidden.
        await globalThis.conditionPromise(
          () => sources.every(({ element }) => hasSyntax(element)),
          "all source examples to receive syntax after the scroll",
          15000,
        );
        await globalThis.conditionPromise(
          () => !port.querySelector("[data-scroll-preview]"),
          "native sample effects to return",
        );
        assert.ok(Math.abs(port.scrollHeight - port.clientHeight - range) <= 1);
        console.log(
          "STYLEGUIDE_SCROLL=" +
            JSON.stringify({
              pass,
              frames: intervals.length,
              baselineMs,
              fps: (intervals.length * 1000) / (last - start),
              estimatedMissedFrames: intervals.reduce(
                (sum, ms) => sum + Math.max(0, Math.round(ms / baselineMs) - 1),
                0,
              ),
              p95: percentile(intervals, 0.95),
              p99: percentile(intervals, 0.99),
              longestFrame: Math.max(...intervals),
              entered: entered.size,
              numbered,
              colored,
              coloredAtEnd,
              over20ms: intervals.filter((ms) => ms > 20).length,
              over50ms: intervals.filter((ms) => ms > 50).length,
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
