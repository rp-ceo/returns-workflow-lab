"use strict";
async function get(name) {
  const response = await fetch(name);
  if (!response.ok) throw new Error(name);
  return response;
}
async function start() {
  importScripts("./python/pyodide.js");
  const [py, files, db] = await Promise.all([
    loadPyodide({
      indexURL:
        self.packageRoot || new URL("./python/", self.location.href).href,
    }),
    get("./engine.json").then((r) => r.json()),
    get("./inbox.db").then((r) => r.arrayBuffer()),
  ]);
  await py.loadPackage("sqlite3");
  py.FS.mkdir("data");
  for (const [name, source] of Object.entries(files))
    py.FS.writeFile(name, source);
  py.FS.writeFile("inbox.db", new Uint8Array(db));
  const dispatch = py.runPython("from session import dispatch\ndispatch");
  self.onmessage = ({ data: { id, path, body } }) => {
    try {
      const reply = JSON.parse(dispatch(path, JSON.stringify(body ?? {})));
      self.postMessage({ id, ...reply });
    } catch (error) {
      console.error(error);
      self.postMessage({
        id,
        error: "Could not process this request. Try a different sample.",
      });
    }
  };
  self.postMessage({ ready: true });
}
start().catch((error) => {
  console.error(error);
  self.postMessage({ failed: true });
});
