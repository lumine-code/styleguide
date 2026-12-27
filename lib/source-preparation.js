const queues = new WeakMap();

// An expanded guide has dozens of independent editors. Give one example
// each idle turn and yield the whole queue during wheel and thumb gestures.
module.exports = class SourcePreparation {
  static add(block) {
    const { source } = block;
    const owner = source.ownerDocument.defaultView;
    if (!owner || !source.prepareOffscreenLines) return;
    const port = source.closest(".styleguide-sections");
    if (!port) return;
    let queue = queues.get(port);
    if (!queue || queue.owner !== owner) {
      queue = new SourcePreparation(port, owner);
      queues.set(port, queue);
    }
    queue.blocks.set(block.element, block);
    queue.observer.observe(block.element);
    return queue;
  }

  constructor(port, owner) {
    this.port = port;
    this.owner = owner;
    this.blocks = new Map();
    this.pending = new Set();
    // Observe the outer box. The clipped editor inside it still supplies
    // the wrapped height and stays out of the expensive reveal path.
    this.observer = new owner.IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const block = this.blocks.get(target);
          if (!block) continue;
          if (isIntersecting) this.pending.add(block);
          else this.pending.delete(block);
        }
        this.moved = true;
        this.schedule();
      },
      { root: port, rootMargin: "480px 0px" },
    );
    port.addEventListener("scroll", this.pause, true);
    port.addEventListener("wheel", this.pause, { capture: true, passive: true });
  }

  schedule() {
    if (this.idle || this.resume != null || !this.pending.size) return;
    const request = {};
    this.idle = request;
    request.id = this.owner.requestIdleCallback(
      () => {
        if (request !== this.idle) return;
        this.idle = null;
        if (!this.pending.size) return;
        if (this.moved) this.prioritizeVisible();
        this.prepare(this.pending.values().next().value);
      },
      { timeout: 200 },
    );
  }

  // A fast jump can cross dozens of examples. Read all positions once,
  // after movement ends, so the destination gets the first idle turns.
  prioritizeVisible() {
    this.moved = false;
    const port = this.port.getBoundingClientRect();
    const visible = [];
    const others = [];
    for (const block of this.pending) {
      const rect = block.element.getBoundingClientRect();
      if (rect.height && rect.bottom > port.top && rect.top < port.bottom) visible.push(block);
      else others.push(block);
    }
    this.pending = new Set([...visible, ...others]);
  }

  prepare(block) {
    if (!this.blocks.has(block.element)) return;
    const { source } = block;
    try {
      if (source.isConnected && source.ownerDocument.defaultView === this.owner)
        source.prepareOffscreenLines();
    } finally {
      block.cancelPreparation();
      this.schedule();
    }
  }

  pause = () => {
    this.moved = true;
    this.cancel();
    this.resume = this.owner.setTimeout(() => {
      this.resume = null;
      this.schedule();
    }, 100);
  };

  cancel() {
    if (this.idle) this.owner.cancelIdleCallback(this.idle.id);
    if (this.resume != null) this.owner.clearTimeout(this.resume);
    this.idle = this.resume = null;
  }

  remove(block) {
    if (!this.blocks.delete(block.element)) return;
    this.pending.delete(block);
    this.observer.unobserve(block.element);
    if (this.blocks.size) return;
    this.observer.disconnect();
    this.cancel();
    this.port.removeEventListener("scroll", this.pause, true);
    this.port.removeEventListener("wheel", this.pause, true);
    if (queues.get(this.port) === this) queues.delete(this.port);
  }
};
