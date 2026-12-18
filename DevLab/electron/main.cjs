const { app, BrowserWindow, ipcMain, shell, session } = require("electron");
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

function findExecutable(command) {
  const locator = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(locator, [command], { encoding: "utf8", windowsHide: true, timeout: 3000 });
  if (result.status !== 0) return null;
  return String(result.stdout || "").split(/\r?\n/).find(Boolean) || null;
}

function getRuntimeStatus() {
  const candidates = { python: ["python", "python3", "py"], c: ["gcc", "clang"], cpp: ["g++", "clang++"], csharp: ["dotnet", "csc"] };
  const tools = Object.fromEntries(Object.entries(candidates).map(([language, names]) => {
    const executable = names.map(findExecutable).find(Boolean) || null;
    return [language, { available: Boolean(executable), executable }];
  }));
  return { platform: process.platform, desktop: true, online: true, tools };
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, windowsHide: true, shell: false, env: { ...process.env, ...(options.env || {}) } });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeout ?? 30000);
    if (typeof options.stdin === "string" && options.stdin.length) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: `${stderr}${error.message}`, timedOut }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr, timedOut }); });
  });
}

function localCommand(language, directory, sourceFile, outputFile) {
  if (language === "c") return { command: findExecutable("gcc") || findExecutable("clang"), args: [sourceFile, "-std=c17", "-O0", "-o", outputFile] };
  if (language === "cpp") return { command: findExecutable("g++") || findExecutable("clang++"), args: [sourceFile, "-std=c++20", "-O0", "-o", outputFile] };
  return null;
}

async function runLocalNative(payload) {
  if (!payload || !["c", "cpp", "csharp"].includes(payload.language) || typeof payload.source !== "string") throw new Error("Invalid local runtime request.");
  if (payload.source.length > 1024 * 1024) throw new Error("Source file is too large for the local runtime.");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "devlab-"));
  try {
    const extension = payload.language === "c" ? ".c" : payload.language === "cpp" ? ".cpp" : ".cs";
    const sourceFile = path.join(directory, `main${extension}`);
    await fs.writeFile(sourceFile, payload.source, "utf8");
    let compile;
    let executable;
    if (payload.language === "csharp") {
      const dotnet = findExecutable("dotnet");
      if (!dotnet) return { ok: false, unavailable: true, compilerOutput: "", compilerError: "Local .NET SDK was not found.", compilerMessage: "Install .NET SDK from Tool Manager to use Offline C#.", programOutput: "", programError: "", programMessage: "", status: "unavailable" };
      await fs.writeFile(path.join(directory, "DevLab.csproj"), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>disable</Nullable></PropertyGroup></Project>`, "utf8");
      compile = await runProcess(dotnet, ["build", "--nologo", "--verbosity", "quiet"], { cwd: directory, timeout: 45000 });
      executable = path.join(directory, "bin", "Debug", "net8.0", "DevLab.dll");
    } else {
      executable = path.join(directory, process.platform === "win32" ? "devlab.exe" : "devlab");
      const compiler = localCommand(payload.language, directory, sourceFile, executable);
      if (!compiler.command) return { ok: false, unavailable: true, compilerOutput: "", compilerError: `No local ${payload.language === "cpp" ? "C++" : "C"} compiler was found.`, compilerMessage: "Install GCC or Clang from Tool Manager to use Offline mode.", programOutput: "", programError: "", programMessage: "", status: "unavailable" };
      compile = await runProcess(compiler.command, compiler.args, { cwd: directory, timeout: 45000 });
    }
    if (compile.code !== 0 || compile.timedOut) return { ok: false, compilerOutput: compile.stdout, compilerError: compile.stderr, compilerMessage: compile.timedOut ? "Compilation timed out." : "Compilation failed.", programOutput: "", programError: "", programMessage: "", status: String(compile.code) };
    const run = payload.language === "csharp" ? await runProcess(findExecutable("dotnet"), [executable], { cwd: directory, stdin: payload.stdin || "", timeout: 30000 }) : await runProcess(executable, [], { cwd: directory, stdin: payload.stdin || "", timeout: 30000 });
    return { ok: run.code === 0 && !run.timedOut, compilerOutput: compile.stdout, compilerError: "", compilerMessage: "", programOutput: run.stdout, programError: run.stderr, programMessage: run.timedOut ? "Program timed out." : "", status: String(run.code) };
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

function createWindow() {
  const window = new BrowserWindow({ width: 1440, height: 920, minWidth: 980, minHeight: 640, backgroundColor: "#0b0d10", title: "DevLab — Standalone IDE", webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url); return { action: "deny" }; });
  window.loadFile(path.join(__dirname, "..", "dist", "public", "index.html"));
}

ipcMain.handle("runtime:status", () => getRuntimeStatus());
ipcMain.handle("runtime:run-local", (_event, payload) => runLocalNative(payload));

app.whenReady().then(() => { createWindow(); app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
