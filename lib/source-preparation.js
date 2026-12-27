const queues = new WeakMap();

// An expanded guide has dozens of independent editors. Give one example
// each idle turn and yield the whole queue during wheel and thumb gestures.
module.exports = class SourcePreparation {
  static add(source) {
    const owner = source.ownerDocument.defaultView;
    if (!owner || !source.prepareOffscreenLines) return;
    const port = source.closest(".styleguide-sections") ?? source;
    let queue = queues.get(port);
    if (!queue) {
      queue = new SourcePreparation(port, owner);
      queues.set(port, queue);
    }
    queue.pending.add(source);
    queue.schedule();
    return queue;
  }

  constructor(port, owner) {
    this.port = port;
    this.owner = owner;
    this.pending = new Set();
    port.addEventListener("scroll", this.pause, true);
    port.addEventListener("wheel", this.pause, { capture: true, passive: true });
  }

  schedule() {
    if (this.idle || this.resume != null || !this.pending.size) return;
    const request = {};
    this.idle = request;
    request.id = this.owner.requestIdleCallback(() => {
      if (request !== this.idle) return;
      this.idle = null;
      const source = this.pending.values().next().value;
      this.remove(source);
      try {
        if (source.isConnected && source.ownerDocument.defaultView === this.owner)
          source.prepareOffscreenLines();
      } finally {
        this.schedule();
      }
    });
  }

  pause = () => {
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

  remove(source) {
    if (!this.pending.delete(source) || this.pending.size) return;
    this.cancel();
    this.port.removeEventListener("scroll", this.pause, true);
    this.port.removeEventListener("wheel", this.pause, true);
    queues.delete(this.port);
  }
};
