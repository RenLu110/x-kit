// Local-only activity snapshots for accounts the viewer follows. Stores handle, post count
// and dates; nothing else from the profile. Also keeps a rolling log of unfollows the
// user performed by hand, so the panel can suggest a slower pace.
function createActivityStore({ C, storage = null, onChange = () => {} }) {
  const KEY = "cleanup:v1";
  const MAX_ACCOUNTS = 8000;
  const KEEP_ACCOUNT_DAYS = 365;
  const KEEP_LOG_DAYS = 7;
  const HOUR = 60 * 60 * 1000;
  let state = empty();
  let dirty = false,
    timer = null,
    version = 0;
  function empty() {
    return { started: null, accounts: {}, unfollows: [] };
  }
  function normalize(raw) {
    const out = empty();
    if (!raw || typeof raw !== "object") return out;
    if (Number.isFinite(raw.started)) out.started = raw.started;
    if (raw.accounts && typeof raw.accounts === "object")
      for (const [key, value] of Object.entries(raw.accounts)) {
        const name = C.handle(key);
        const entry = C.activityEntry(value);
        if (name && entry) out.accounts[name] = entry;
      }
    if (Array.isArray(raw.unfollows))
      out.unfollows = raw.unfollows
        .filter((item) => C.handle(item?.h) && Number.isFinite(item?.t))
        .map((item) => ({ h: C.handle(item.h), t: item.t }));
    return out;
  }
  function merge(a, b) {
    const accounts = { ...a.accounts };
    for (const [name, entry] of Object.entries(b.accounts))
      if (!accounts[name] || accounts[name].t < entry.t) accounts[name] = entry;
    const seen = new Set();
    const unfollows = [];
    for (const item of [...a.unfollows, ...b.unfollows]) {
      const key = item.h + ":" + item.t;
      if (seen.has(key)) continue;
      seen.add(key);
      unfollows.push(item);
    }
    const starts = [a.started, b.started].filter(Number.isFinite);
    return {
      started: starts.length ? Math.min(...starts) : null,
      accounts,
      unfollows,
    };
  }
  function prune(value, at = Date.now()) {
    const unfollows = value.unfollows
      .filter((item) => item.t > at - KEEP_LOG_DAYS * C.DAY)
      .sort((x, y) => x.t - y.t)
      .slice(-2000);
    let entries = Object.entries(value.accounts).filter(
      ([, entry]) => entry.t > at - KEEP_ACCOUNT_DAYS * C.DAY,
    );
    if (entries.length > MAX_ACCOUNTS)
      entries = entries.sort((x, y) => y[1].t - x[1].t).slice(0, MAX_ACCOUNTS);
    return {
      started: entries.length ? value.started : null,
      accounts: Object.fromEntries(entries),
      unfollows,
    };
  }
  function changed() {
    version++;
    dirty = true;
    if (!timer) timer = setTimeout(flush, 1500);
    onChange();
  }
  function flush() {
    timer = null;
    if (!dirty || !storage) return;
    dirty = false;
    Promise.resolve()
      .then(() => storage.get(KEY))
      .then((stored) => {
        const current = normalize(
          stored && typeof stored === "object" ? stored[KEY] : null,
        );
        state = prune(merge(current, state));
        return storage.set({ [KEY]: state });
      })
      .catch(() => {
        /* Keep the in-memory copy; the next change retries. */
      });
  }
  function load() {
    if (!storage) return Promise.resolve();
    return Promise.resolve()
      .then(() => storage.get(KEY))
      .then((stored) => {
        state = prune(
          merge(
            normalize(stored && typeof stored === "object" ? stored[KEY] : null),
            state,
          ),
        );
        version++;
        onChange();
      })
      .catch(() => {});
  }
  // Another tab wrote or cleared the record.
  function external(value) {
    state =
      value === undefined ? empty() : prune(merge(normalize(value), state));
    version++;
    onChange();
  }
  function observe(handle, posts, at = Date.now()) {
    const name = C.handle(handle);
    if (!name || !C.count(posts)) return;
    const previous = state.accounts[name];
    const next = C.observeActivity(previous, posts, at);
    if (
      previous &&
      previous.b === next.b &&
      previous.s === next.s &&
      previous.p === next.p &&
      next.t - previous.t < HOUR
    )
      return;
    state.accounts[name] = next;
    if (!Number.isFinite(state.started)) state.started = at;
    changed();
  }
  function recordUnfollow(handle, at = Date.now()) {
    const name = C.handle(handle);
    if (!name) return;
    state.unfollows.push({ h: name, t: at });
    changed();
  }
  function clear() {
    state = empty();
    dirty = false;
    version++;
    onChange();
    if (storage)
      Promise.resolve()
        .then(() => storage.remove(KEY))
        .catch(() => {});
  }
  return {
    KEY,
    load,
    external,
    observe,
    recordUnfollow,
    clear,
    get: (handle) => state.accounts[C.handle(handle)] || null,
    counts: (at = Date.now()) => C.unfollowCounts(state.unfollows, at),
    stats: () => ({
      accounts: Object.keys(state.accounts).length,
      started: state.started,
    }),
    version: () => version,
  };
}
