"use strict";
window.demoRequest = (() => {
  document.getElementById("load-scenarios").textContent = "Reset demo";
  document.getElementById("refresh").hidden = true;
  const read = window.offlineDesk?.read || ((name) => fetch(name));
  const initial = read("./initial.json").then((r) => {
    if (!r.ok)
      throw new Error("Could not load the examples. Refresh to retry.");
    return r.json();
  });
  let worker;
  let ready;
  const pending = new Map();
  const status = document.getElementById("session-status");
  status.hidden = false;
  let unavailable;
  function start() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      worker = window.offlineDesk?.worker() || new Worker("./worker.js");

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
        if (data.loading) {
          status.textContent = `Opening the inbox · ${(data.loading / 1e6).toFixed(1)} MB loaded`;
          window.dispatchEvent(
            new CustomEvent("inbox-loading", { detail: status.textContent }),
          );
          return;
        }
        if (data.ready) {
          clearTimeout(timeout);
          status.textContent =
            "AI suggests an intent from similar examples. You review each draft. Fictional orders only.";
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
    return ready;
  }
  window.addEventListener("open-inbox", start);
  if (location.hash === "#inbox" || !document.getElementById("live-view"))
    start();
  document
    .querySelector('[data-view="queue"]')
    .addEventListener("click", start);
  let first = true;
  let id = 0;
  return async (path, body) => {
    if (path === "/api/evaluation") {
      const response = await read("./evaluation.json");
      if (!response.ok) throw new Error("Could not load the comparison.");
      return response.json();
    }
    const base = await initial;
    if (path === "/api/state" && first) {
      first = false;
      return base;
    }
    await start();
    if (unavailable) throw unavailable;
    const result = await new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      worker.postMessage({ id, path, body });
    });
    return path === "/api/state" ? { ...base, ...result } : result;
  };
})();
