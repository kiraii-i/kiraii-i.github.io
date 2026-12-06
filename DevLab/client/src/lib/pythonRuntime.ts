export const PYTHON_VERSION = "3.12";

export type PackageStatus = {
  state: "installing" | "installed" | "error";
  message?: string;
};

const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";

export function packageIdentity(requirement: string) {
  const distribution = requirement
    .trim()
    .split(/[<>=!~;\[]/, 1)[0]
    .trim()
    .toLowerCase();
  return distribution.replace(/[-_.]+/g, "-");
}

export function createPythonWorker() {
  const workerSource = `
    let pyodide = null;
    let pyodideLoad = null;
    const loadedPackages = new Set();

    async function ensureRuntime(action, packageName) {
      if (!pyodideLoad) {
        self.postMessage({ type: "status", action, text: "loading", packageName });
        importScripts("${PYODIDE_BASE}pyodide.js");
        pyodideLoad = loadPyodide({ indexURL: "${PYODIDE_BASE}" }).catch((error) => {
          pyodideLoad = null;
          throw error;
        });
      }
      pyodide = await pyodideLoad;
      self.postMessage({ type: "runtime-ready" });
      return pyodide;
    }

    async function installPackage(requirement) {
      const name = String(requirement || "").trim();
      if (!name) throw new Error("Enter a package name.");
      if (loadedPackages.has(name)) {
        self.postMessage({ type: "package-status", packageName: name, state: "installed", message: "Ready in this browser runtime" });
        return;
      }

      self.postMessage({ type: "package-status", packageName: name, state: "installing", message: "Resolving a Pyodide or compatible PyPI wheel…" });
      await pyodide.loadPackage("micropip");
      pyodide.globals.set("__devlab_package_requirement", name);
      try {
        await pyodide.runPythonAsync("import micropip; await micropip.install(__devlab_package_requirement)");
      } finally {
        try { pyodide.globals.delete("__devlab_package_requirement"); } catch { /* Runtime may have failed. */ }
      }
      loadedPackages.add(name);
      self.postMessage({ type: "package-status", packageName: name, state: "installed", message: "Installed in this browser session" });
    }

    self.onmessage = async (event) => {
      const message = event.data;
      if (!message || !["run", "install", "sync-packages"].includes(message.type)) return;
      const action = message.type;
      try {
        await ensureRuntime(action === "run" ? "run" : "install", message.packageName);
      } catch (error) {
        const text = error && error.message ? error.message : String(error);
        if (action === "run") {
          self.postMessage({ type: "error", action: "run", text, code: message.code, fileName: message.fileName, cell: message.cell });
        } else {
          const failedPackages = action === "install" ? [message.packageName] : (message.packages || []);
          for (const packageName of failedPackages) {
            if (packageName) self.postMessage({ type: "package-status", packageName, state: "error", message: text });
          }
        }
        return;
      }

      if (action === "install") {
        try { await installPackage(message.packageName); }
        catch (error) {
          const text = error && error.message ? error.message : String(error);
          self.postMessage({ type: "package-status", packageName: message.packageName, state: "error", message: text });
        }
        return;
      }
      if (action === "sync-packages") {
        for (const packageName of (message.packages || [])) {
          try { await installPackage(packageName); }
          catch (error) {
            const text = error && error.message ? error.message : String(error);
            self.postMessage({ type: "package-status", packageName, state: "error", message: text });
          }
        }
        self.postMessage({ type: "packages-synced" });
        return;
      }

      try {
        for (const packageName of (message.packages || [])) {
          try { await installPackage(packageName); }
          catch (error) {
            const text = error && error.message ? error.message : String(error);
            self.postMessage({ type: "package-status", packageName, state: "error", message: text });
            throw error;
          }
        }
        pyodide.setStdout({ batched: (text) => self.postMessage({ type: "stdout", text }) });
        pyodide.setStderr({ batched: (text) => self.postMessage({ type: "stderr", text }) });
        const inputValues = Array.isArray(message.inputValues) ? message.inputValues : [];
        let inputInstalled = false;
        try {
          if (inputValues.length) {
            pyodide.globals.set("__devlab_input_json", JSON.stringify(inputValues));
            await pyodide.runPythonAsync(\`
import builtins as __devlab_builtins
import json as __devlab_json
__devlab_original_input = __devlab_builtins.input
__devlab_input_values = iter(__devlab_json.loads(__devlab_input_json))
def __devlab_input(prompt=""):
    if prompt:
        print(prompt, end="", flush=True)
    try:
        value = next(__devlab_input_values)
    except StopIteration as error:
        raise EOFError("DevLab collected one answer per input() call before the run.") from error
    print(value, flush=True)
    return value
__devlab_builtins.input = __devlab_input
\`);
            inputInstalled = true;
          }
          self.postMessage({ type: "status", action: "run", text: "running" });
          const wrappedCode = "exec(compile(" + JSON.stringify(message.code) + ", " + JSON.stringify(message.fileName || "<workspace>") + ', "exec"))';
          const result = await pyodide.runPythonAsync(wrappedCode);
          if (result !== undefined && result !== null) {
            const output = String(result);
            if (output && output !== "None") self.postMessage({ type: "result", text: output + "\\n" });
            if (typeof result === "object" && typeof result.destroy === "function") result.destroy();
          }
          self.postMessage({ type: "done" });
        } finally {
          if (inputInstalled) {
            try {
              await pyodide.runPythonAsync(\`
import builtins as __devlab_builtins
__devlab_builtins.input = __devlab_original_input
del __devlab_original_input
del __devlab_input_values
del __devlab_input
del __devlab_input_json
\`);
            } catch { /* Keep the runtime usable even if user code removed the temporary input state. */ }
          }
        }
      } catch (error) {
        const text = error && error.message ? error.message : String(error);
        self.postMessage({ type: "error", action: "run", text, code: message.code, fileName: message.fileName, cell: message.cell });
      }
    };
  `;
  const objectUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
  const worker = new Worker(objectUrl);
  return {
    worker,
    dispose() {
      worker.terminate();
      URL.revokeObjectURL(objectUrl);
    },
  };
}
