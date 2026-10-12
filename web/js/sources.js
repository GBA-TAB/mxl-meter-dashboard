// The meter sources: one WebSocket per source, through the server's relay (/ws/source/{id}).
//
// - `init` (meter/init) arrives first and again on INIT: the slots, the watched flows and the
//   domain's available audio flows.
// - `on(prefix, fn)` delivers each `{path, value}` under a prefix (`meter/pgm`,
//   `meter/flow/{id}`) as fn(field, value).
// - `watch(flow, mode, layout)` counts the page's widgets per flow: one WATCH in the most
//   demanding mode any widget asked for, UNWATCH when the last lets go, again after a reconnect.

const sources = new Map();
let catalogue = [];

export async function loadCatalogue() {
  try {
    catalogue = await (await fetch('/api/sources', { cache: 'no-store' })).json();
  } catch {
    // keep the last
  }
  return catalogue;
}

export function catalogueOf() {
  return catalogue;
}

export function sourceById(id) {
  if (!id) return null;
  let s = sources.get(id);
  if (!s) {
    s = new Source(id);
    sources.set(id, s);
  }
  return s;
}

export function allSources() {
  return [...sources.values()];
}

/** A widget target as a path prefix. */
export function prefixOf(target) {
  if (!target) return null;
  return target.kind === 'flow' ? `meter/flow/${target.id}` : `meter/${target.id}`;
}

class Source {
  constructor(id) {
    this.id = id;
    this.init = null;
    this.status = 'connecting';
    this.lastError = null;
    this.listeners = new Map();
    this.initListeners = new Set();
    this.watches = new Map(); // flow -> Map(token -> {mode, layout})
    this.sent = new Map(); // flow -> what was last sent
    this.pending = new Map();
    this.nextId = 1;
    this.tokens = 0;
    this.connect();
  }

  label() {
    return catalogue.find((c) => c.id === this.id)?.label || this.id;
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/source/${encodeURIComponent(this.id)}`);
    this.ws = ws;
    this.status = 'connecting';
    ws.onopen = () => {
      this.status = 'open';
      this.lastError = null;
      this.sent.clear();
      for (const flow of this.watches.keys()) this.resync(flow);
    };
    ws.onmessage = (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.op) {
        if (m.op === 'ERROR') {
          this.lastError = m.message;
          console.warn(`${this.label()}:`, m.message);
        }
        const p = this.pending.get(m.id);
        if (p) {
          this.pending.delete(m.id);
          m.op === 'ACK' ? p.resolve() : p.reject(new Error(m.message));
        }
        return;
      }
      if (m.path === 'meter/init') {
        this.init = m.value;
        for (const fn of this.initListeners) fn(this.init);
        return;
      }
      const cut = m.path.lastIndexOf('/');
      const fns = this.listeners.get(m.path.slice(0, cut));
      if (fns) {
        const field = m.path.slice(cut + 1);
        for (const fn of fns) fn(field, m.value);
      }
    };
    ws.onclose = () => {
      this.status = 'closed';
      for (const p of this.pending.values()) p.reject(new Error('connection closed'));
      this.pending.clear();
      setTimeout(() => this.connect(), 2000);
    };
  }

  onInit(fn) {
    this.initListeners.add(fn);
    if (this.init) fn(this.init);
    return () => this.initListeners.delete(fn);
  }

  on(prefix, fn) {
    if (!this.listeners.has(prefix)) this.listeners.set(prefix, new Set());
    this.listeners.get(prefix).add(fn);
    return () => this.listeners.get(prefix)?.delete(fn);
  }

  /** Returns the release function. */
  watch(flow, mode, layout) {
    const token = ++this.tokens;
    if (!this.watches.has(flow)) this.watches.set(flow, new Map());
    this.watches.get(flow).set(token, { mode, layout });
    this.resync(flow);
    return () => {
      const w = this.watches.get(flow);
      if (!w) return;
      w.delete(token);
      if (!w.size) this.watches.delete(flow);
      this.resync(flow);
    };
  }

  resync(flow) {
    const w = this.watches.get(flow);
    const path = `meter/flow/${flow}`;
    if (!w) {
      if (this.sent.has(flow)) this.send({ op: 'UNWATCH', path });
      this.sent.delete(flow);
      return;
    }
    const entries = [...w.values()];
    const mode = entries.some((e) => e.mode === 'full') ? 'full' : 'overview';
    const layout = entries.map((e) => e.layout).filter(Boolean).pop() || null;
    const key = `${mode}|${layout}`;
    if (this.sent.get(flow) === key) return;
    const value = { mode };
    if (layout) value.layout = layout;
    if (this.send({ op: 'WATCH', path, value })) this.sent.set(flow, key);
  }

  send(msg) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** A command answered by ACK / ERROR. */
  command(op, path, value) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.send({ op, path, value, id })) return reject(new Error('not connected'));
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('no answer'));
      }, 5000);
    });
  }

  /** The label of a target, from init. */
  targetLabel(target) {
    if (!target || !this.init) return target?.id || '';
    if (target.kind === 'slot') return this.init.topology.slots.find((s) => s.id === target.id)?.label || target.id;
    return this.init.topology.available.find((f) => f.id === target.id)?.label || target.id.slice(0, 8);
  }

  channelsOf(target) {
    if (!target || !this.init) return null;
    if (target.kind === 'flow') return this.init.topology.available.find((f) => f.id === target.id)?.channels ?? null;
    return null;
  }
}
