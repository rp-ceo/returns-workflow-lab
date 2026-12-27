"use strict";
window.demoRequest = (() => {
  document.getElementById("load-scenarios").textContent = "Reset demo";
  document.getElementById("refresh").hidden = true;
  const initial = fetch("./initial.json").then((r) => {
    if (!r.ok)
      throw new Error("Could not load the examples. Refresh to retry.");
    return r.json();
  });
  const worker = new Worker("./worker.js");
  const pending = new Map();
  const status = document.getElementById("session-status");
  status.hidden = false;
  let unavailable;
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => fail(), 90000);
    function fail() {
      clearTimeout(timeout);
      worker.terminate();
      status.textContent =
        "Could not start Python. Reload to retry. You can still explore the samples.";
      const error = new Error(
        "Processing unavailable. Reload this tab to try again.",
      );
      unavailable = error;
      reject(error);
      for (const request of pending.values()) request.reject(error);
      pending.clear();
    }
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.failed) return fail();
      if (data.ready) {
        clearTimeout(timeout);
        status.textContent =
          "When rules miss a phrase, AI suggests the intent. You review every reply.";
        resolve();
        return;
      }
      const request = pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      if (data.error)
        request.reject(
          Object.assign(new Error(data.error), { status: data.status }),
        );
      else request.resolve(data.result);
    };
  });
  ready.catch(() => {});
  let first = true;
  let id = 0;
  return async (path, body) => {
    const base = await initial;
    if (path === "/api/state" && first) {
      first = false;
      return base;
    }
    await ready;
    if (unavailable) throw unavailable;
    const result = await new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      worker.postMessage({ id, path, body });
    });
    return path === "/api/state" ? { ...base, runs: result } : result;
  };
})();
