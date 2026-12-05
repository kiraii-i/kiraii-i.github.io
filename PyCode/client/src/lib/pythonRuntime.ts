export const PYTHON_VERSION = "3.12";

export type PackageStatus = {
  state: "installing" | "installed" | "error";
  message?: string;
};

const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";

export function createPythonWorker() {
  const workerSource = `
    let pyodide = null;
    let pyodideLoad = null;
    const loadedPackages = new Set();

    async function ensureRuntime(action, packageName) {
      if (!pyodideLoad) {
        self.postMessage({ type: "status", action, text: "loading", packageName });
        importScripts("${PYODIDE_BASE}pyodide.js");
        pyodideLoad = loadPyodide({ indexURL: "${PYODIDE_BASE}" });
      }
      pyodide = await pyodideLoad;
      self.postMessage({ type: "runtime-ready" });
      return pyodide;
    }

    async function installPackage(name) {
      if (loadedPackages.has(name)) {
        self.postMessage({ type: "package-status", packageName: name, state: "installed", message: "Already loaded in this browser session" });
        return;
      }
      self.postMessage({ type: "package-status", packageName: name, state: "installing", message: "Resolving package…" });
      try {
        try {
          await pyodide.loadPackage(name);
        } catch (builtInError) {
          await pyodide.loadPackage("micropip");
          await pyodide.runPythonAsync("import micropip; await micropip.install(" + JSON.stringify(name) + ")");
        }
        loadedPackages.add(name);
        self.postMessage({ type: "package-status", packageName: name, state: "installed", message: "Installed in this browser session" });
      } catch (error) {
        const text = error && error.message ? error.message : String(error);
        self.postMessage({ type: "package-status", packageName: name, state: "error", message: text });
        throw error;
      }
    }

    self.onmessage = async (event) => {
      const message = event.data;
      if (!message || (message.type !== "run" && message.type !== "install")) return;
      const action = message.type;
      try {
        await ensureRuntime(action, message.packageName);
        if (action === "install") {
          await installPackage(message.packageName);
          return;
        }
        for (const packageName of (message.packages || [])) await installPackage(packageName);
        pyodide.setStdout({ batched: (text) => self.postMessage({ type: "stdout", text }) });
        pyodide.setStderr({ batched: (text) => self.postMessage({ type: "stderr", text }) });
        const inputValues = Array.isArray(message.inputValues) ? message.inputValues : [];
        let inputInstalled = false;
        try {
          if (inputValues.length) {
            pyodide.globals.set("__pycove_input_json", JSON.stringify(inputValues));
            await pyodide.runPythonAsync(\`
import builtins as __pycove_builtins
import json as __pycove_json
__pycove_original_input = __pycove_builtins.input
__pycove_input_values = iter(__pycove_json.loads(__pycove_input_json))
def __pycove_input(prompt=""):
    if prompt:
        print(prompt, end="", flush=True)
    try:
        value = next(__pycove_input_values)
    except StopIteration as error:
        raise EOFError("PyCove collected one answer per input() call before the run.") from error
    print(value, flush=True)
    return value
__pycove_builtins.input = __pycove_input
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
import builtins as __pycove_builtins
__pycove_builtins.input = __pycove_original_input
del __pycove_original_input
del __pycove_input_values
del __pycove_input
del __pycove_input_json
\`);
            } catch { /* Keep the runtime usable even if user code removed the temporary input state. */ }
          }
        }
      } catch (error) {
        const text = error && error.message ? error.message : String(error);
        if (action === "install") {
          self.postMessage({ type: "package-status", packageName: message.packageName, state: "error", message: text });
        } else {
          self.postMessage({ type: "error", action: "run", text, code: message.code, fileName: message.fileName, cell: message.cell });
        }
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
