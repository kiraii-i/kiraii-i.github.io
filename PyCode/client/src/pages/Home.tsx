import {
  AlertCircle,
  Check,
  ChevronDown,
  Circle,
  Clock3,
  Code2,
  Download,
  FileCode2,
  Files,
  FolderOpen,
  Package,
  Pencil,
  Palette,
  Play,
  Plus,
  Search,
  Settings2,
  Square,
  TerminalSquare,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CodeEditor from "@/components/CodeEditor";
import PackageManager from "@/components/PackageManager";
import { createPythonWorker, type PackageStatus } from "@/lib/pythonRuntime";

type WorkspaceFiles = Record<string, string>;
type OutputKind = "command" | "stdout" | "stderr" | "result" | "system";
type OutputLine = { id: number; text: string; kind: OutputKind };
type RunState = "idle" | "loading" | "running" | "done" | "error";
type ThemeKey = "vscode-dark" | "light";

const STORAGE_KEY = "pycove.workspace.v1";
const PACKAGES_KEY = "pycove.packages.v1";
const THEME_KEY = "pycove.theme.v1";
const PROJECT_NAME_KEY = "pycove.project-name.v1";
const themes: { id: ThemeKey; label: string }[] = [
  { id: "vscode-dark", label: "VS Code Dark" },
  { id: "light", label: "Light" },
];
const starterFiles: WorkspaceFiles = {
  "main.py": `# Welcome to PyCove\n# A little Python, running right here in your browser.\n\ndef greet(name: str) -> str:\n    return f"Hello, {name}!"\n\ndef main() -> None:\n    friends = ["Ada", "Grace", "Katherine"]\n    for friend in friends:\n        print(greet(friend))\n\nif __name__ == "__main__":\n    main()\n`,
  "fibonacci.py": `# The Fibonacci sequence, one generator at a time\n\ndef fibonacci(count: int):\n    a, b = 0, 1\n    for _ in range(count):\n        yield a\n        a, b = b, a + b\n\nsequence = list(fibonacci(12))\nprint(" → ".join(map(str, sequence)))\nprint(f"\\nFound {len(sequence)} numbers.")\n`,
  "word_count.py": `from collections import Counter\n\npoem = \"\"\"\nCode is a craft and thought made clear,\nA tiny step, a bright idea.\nRun it once and watch it grow,\nOne good line at a time.\n\"\"\"\n\nwords = [word.strip(\",.!?\\n\").lower() for word in poem.split()]\ncounts = Counter(words)\nfor word, count in counts.most_common(6):\n    print(f\"{word:>8}  {'▰' * count}  {count}\")\n`,
};

function readSavedWorkspace(): { files: WorkspaceFiles; activeFile: string } {
  if (typeof window === "undefined") return { files: starterFiles, activeFile: "main.py" };
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as { files?: WorkspaceFiles; activeFile?: string };
      if (parsed.files && Object.keys(parsed.files).length > 0) {
        const activeFile = parsed.activeFile && parsed.files[parsed.activeFile] !== undefined ? parsed.activeFile : Object.keys(parsed.files)[0];
        return { files: parsed.files, activeFile };
      }
    }
  } catch { /* Storage can be disabled; the editor still works in memory. */ }
  return { files: starterFiles, activeFile: "main.py" };
}

function readSavedPackages(): string[] {
  try {
    const saved = window.localStorage.getItem(PACKAGES_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch { return []; }
}

function readSavedTheme(): ThemeKey {
  try {
    const saved = window.localStorage.getItem(THEME_KEY) as ThemeKey | null;
    if (saved && themes.some((theme) => theme.id === saved)) return saved;
  } catch { /* Use the selected project default. */ }
  return "vscode-dark";
}

function readSavedProjectName(): string {
  if (typeof window === "undefined") return "My First Project";
  try {
    const saved = window.localStorage.getItem(PROJECT_NAME_KEY)?.trim();
    if (saved) return saved;
  } catch { /* Use the default project label. */ }
  return "My First Project";
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/x-python;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function getPythonInputPrompts(source: string): string[] {
  const codeOnly = source.replace(
    /#[^\n]*|(?:[rRuUfFbB]{0,2})?"""[\s\S]*?"""|(?:[rRuUfFbB]{0,2})?'''[\s\S]*?'''|(?:[rRuUfFbB]{0,2})?"(?:\\.|[^"\\])*"|(?:[rRuUfFbB]{0,2})?'(?:\\.|[^'\\])*'/g,
    (part) => part.replace(/[^\n]/g, " "),
  );
  const prompts: string[] = [];
  for (const match of codeOnly.matchAll(/\binput\s*\(/g)) {
    const start = (match.index ?? 0) + match[0].length;
    const literal = /^\s*(?:[rRuUfFbB]{0,2})?("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/s.exec(source.slice(start));
    const rawPrompt = literal?.[1];
    const prompt = rawPrompt?.slice(1, -1).replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\([\\'"])/g, "$1");
    prompts.push(prompt?.trim() || `Python input ${prompts.length + 1}`);
  }
  return prompts;
}

export default function Home() {
  const [workspace, setWorkspace] = useState(readSavedWorkspace);
  const [projectName, setProjectName] = useState(readSavedProjectName);
  const [openFiles, setOpenFiles] = useState<string[]>(() => Object.keys(workspace.files));
  const [projectExpanded, setProjectExpanded] = useState(true);
  const [packages, setPackages] = useState(readSavedPackages);
  const [packageStatuses, setPackageStatuses] = useState<Record<string, PackageStatus>>({});
  const [theme, setTheme] = useState<ThemeKey>(readSavedTheme);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [terminalVisible, setTerminalVisible] = useState(true);
  const [packageManagerOpen, setPackageManagerOpen] = useState(false);
  const [runState, setRunState] = useState<RunState>("idle");
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 });
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [consoleLines, setConsoleLines] = useState<OutputLine[]>([]);
  const [activePanel, setActivePanel] = useState<"terminal" | "problems">("terminal");
  const [saveLabel, setSaveLabel] = useState("Saved in this browser");
  const [commandInput, setCommandInput] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const workerRef = useRef<ReturnType<typeof createPythonWorker> | null>(null);
  const outputId = useRef(0);
  const outputRef = useRef<HTMLDivElement>(null);
  const activeCode = workspace.files[workspace.activeFile] ?? "";
  const fileNames = useMemo(() => Object.keys(workspace.files).sort((a, b) => a.localeCompare(b)), [workspace.files]);
  const packageBusy = Object.values(packageStatuses).some((status) => status.state === "installing");

  const appendOutput = useCallback((text: string, kind: OutputKind) => {
    if (!text) return;
    setConsoleLines((current) => [...current, { id: ++outputId.current, text, kind }]);
  }, []);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const session = createPythonWorker();
    session.worker.onmessage = (event: MessageEvent<{ type: string; action?: string; text?: string; state?: PackageStatus["state"]; packageName?: string; message?: string }>) => {
      const message = event.data;
      if (message.type === "runtime-ready") setRuntimeReady(true);
      if (message.type === "status" && message.action === "run" && message.text === "loading") setRunState("loading");
      if (message.type === "status" && message.action === "run" && message.text === "running") setRunState("running");
      if (message.type === "stdout") appendOutput(message.text ?? "", "stdout");
      if (message.type === "stderr") appendOutput(message.text ?? "", "stderr");
      if (message.type === "result") appendOutput(message.text ?? "", "result");
      if (message.type === "done") setRunState("done");
      if (message.type === "error") {
        appendOutput(message.text ?? "Python raised an error.", "stderr");
        setRunState("error");
      }
      if (message.type === "package-status" && message.packageName && message.state) {
        const packageName = message.packageName;
        const status: PackageStatus = { state: message.state, message: message.message };
        setPackageStatuses((current) => ({ ...current, [packageName]: status }));
        if (message.state === "installed") {
          setPackages((current) => current.includes(packageName) ? current : [...current, packageName]);
          appendOutput(`Package ready: ${packageName}`, "system");
        }
        if (message.state === "error") {
          appendOutput(`Could not install ${packageName}: ${message.message ?? "Package installation failed."}`, "stderr");
        }
      }
    };
    session.worker.onerror = (event: ErrorEvent) => {
      appendOutput(event.message || "The Python runtime could not start. Check your connection and try again.", "stderr");
      setRunState("error");
    };
    workerRef.current = session;
    return session;
  }, [appendOutput]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
        setSaveLabel("Saved in this browser");
      } catch { setSaveLabel("Storage unavailable"); }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [workspace]);

  useEffect(() => {
    try { window.localStorage.setItem(PACKAGES_KEY, JSON.stringify(packages)); } catch { /* Package list remains available for this session. */ }
  }, [packages]);

  useEffect(() => {
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* Theme remains active for this session. */ }
  }, [theme]);

  useEffect(() => {
    try { window.localStorage.setItem(PROJECT_NAME_KEY, projectName); } catch { /* Project name remains available for this session. */ }
  }, [projectName]);

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [consoleLines]);

  useEffect(() => () => workerRef.current?.dispose(), []);

  const updateCode = useCallback((code: string) => {
    setSaveLabel("Saving…");
    setWorkspace((current) => ({ ...current, files: { ...current.files, [current.activeFile]: code } }));
  }, []);

  const selectFile = (name: string) => {
    setOpenFiles((current) => current.includes(name) ? current : [...current, name]);
    setWorkspace((current) => ({ ...current, activeFile: name }));
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const createFile = () => {
    const rawName = window.prompt("Name your Python file", "new_file.py");
    if (!rawName) return;
    const name = rawName.trim();
    if (!/^[a-zA-Z0-9_-]+\.py$/.test(name)) {
      window.alert("Use a simple filename ending in .py (letters, numbers, _ or -).");
      return;
    }
    if (workspace.files[name]) {
      window.alert("A file with that name already exists.");
      return;
    }
    setOpenFiles((current) => [...current, name]);
    setWorkspace((current) => ({ activeFile: name, files: { ...current.files, [name]: `# ${name}\n\n` } }));
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const deleteFile = (name: string) => {
    if (fileNames.length <= 1) {
      window.alert("Keep at least one Python file in your workspace.");
      return;
    }
    if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return;
    const nextFiles = { ...workspace.files };
    delete nextFiles[name];
    const nextOpenFiles = openFiles.filter((file) => file !== name);
    let nextActive = workspace.activeFile;
    if (nextActive === name || nextFiles[nextActive] === undefined) nextActive = nextOpenFiles.at(-1) ?? Object.keys(nextFiles).sort()[0];
    if (nextActive && !nextOpenFiles.includes(nextActive)) nextOpenFiles.push(nextActive);
    setOpenFiles(nextOpenFiles);
    setWorkspace({ files: nextFiles, activeFile: nextActive });
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const resetWorkspace = () => {
    if (!window.confirm("Restore the starter files? Your current browser workspace will be replaced.")) return;
    setWorkspace({ files: starterFiles, activeFile: "main.py" });
    setOpenFiles(Object.keys(starterFiles));
    setConsoleLines([]);
  };

  const renameProject = () => {
    const value = window.prompt("Rename project folder", projectName);
    if (value === null) return;
    const nextName = value.trim();
    if (!nextName || nextName.length > 48 || /[\\/\u0000-\u001f]/.test(nextName)) {
      window.alert("Enter a project name up to 48 characters without slashes.");
      return;
    }
    setProjectName(nextName);
  };

  const renameFile = (oldName: string) => {
    const value = window.prompt("Rename Python file", oldName);
    if (value === null) return;
    const newName = value.trim();
    if (!/^[a-zA-Z0-9_-]+\.py$/.test(newName)) {
      window.alert("Use a simple filename ending in .py (letters, numbers, _ or -).");
      return;
    }
    if (newName === oldName) return;
    if (workspace.files[newName] !== undefined) {
      window.alert("A file with that name already exists.");
      return;
    }
    const nextFiles = { ...workspace.files, [newName]: workspace.files[oldName] };
    delete nextFiles[oldName];
    setWorkspace((current) => ({ ...current, files: nextFiles, activeFile: current.activeFile === oldName ? newName : current.activeFile }));
    setOpenFiles((current) => current.map((file) => file === oldName ? newName : file));
  };

  const closeFileTab = (name: string) => {
    const nextOpenFiles = openFiles.filter((file) => file !== name);
    setOpenFiles(nextOpenFiles);
    if (workspace.activeFile === name) {
      setWorkspace((current) => ({ ...current, activeFile: nextOpenFiles.at(-1) ?? "" }));
      setCursorPosition({ line: 1, column: 1 });
      setConsoleLines([]);
    }
  };

  const stopRun = () => {
    workerRef.current?.dispose();
    workerRef.current = null;
    setRunState("idle");
    setPackageStatuses((current) => Object.fromEntries(Object.entries(current).map(([name, status]) => [name, status.state === "installing" ? { state: "error", message: "Runtime stopped; try again on the next run." } : status])));
    appendOutput("Execution stopped.", "system");
  };

  const runCode = useCallback((source: "toolbar" | "terminal" = "toolbar", targetFile = workspace.activeFile) => {
    if (runState === "loading" || runState === "running" || packageBusy) return;
    const code = workspace.files[targetFile];
    if (!targetFile || code === undefined) {
      appendOutput(targetFile ? `No such Python file: ${targetFile}` : "Open a Python file first.", "stderr");
      return;
    }
    const inputPrompts = getPythonInputPrompts(code);
    const inputValues: string[] = [];
    if (inputPrompts.length) {
      setActivePanel("terminal");
      setTerminalVisible(true);
    }
    for (const [index, prompt] of inputPrompts.entries()) {
      const value = window.prompt(prompt || `Python input ${index + 1}`, "");
      if (value === null) {
        setActivePanel("terminal");
        setTerminalVisible(true);
        appendOutput("Run cancelled because a required input value was not provided.", "system");
        return;
      }
      inputValues.push(value);
    }
    if (source === "toolbar") setConsoleLines([{ id: ++outputId.current, text: `python ${targetFile}`, kind: "command" }]);
    setActivePanel("terminal");
    setTerminalVisible(true);
    setRunState("loading");
    ensureWorker().worker.postMessage({ type: "run", code, packages, inputValues });
  }, [appendOutput, ensureWorker, packageBusy, packages, runState, workspace.activeFile, workspace.files]);

  const installPackage = (packageName: string) => {
    if (packageBusy || runState === "loading" || runState === "running") return;
    setPackageStatuses((current) => ({ ...current, [packageName]: { state: "installing", message: "Preparing browser runtime…" } }));
    ensureWorker().worker.postMessage({ type: "install", packageName });
  };

  const removePackage = (packageName: string) => {
    setPackages((current) => current.filter((item) => item !== packageName));
    setPackageStatuses((current) => {
      const next = { ...current };
      delete next[packageName];
      return next;
    });
  };

  const submitTerminalCommand = (rawCommand: string) => {
    const command = rawCommand.trim();
    if (!command) return;
    setCommandHistory((current) => [...current, command].slice(-80));
    setHistoryIndex(-1);
    setCommandInput("");
    const parts = command.split(/\s+/);
    const commandName = parts[0].toLowerCase();
    const args = parts.slice(1);
    if (commandName === "clear") {
      setConsoleLines([]);
      return;
    }
    appendOutput(command, "command");

    if (commandName === "run" || commandName === "python") {
      if (commandName === "python" && ["--version", "-V", "-v"].includes(args[0])) {
        appendOutput("Python 3.12 · Pyodide WebAssembly", "stdout");
        return;
      }
      const targetFile = args[0] ?? workspace.activeFile;
      if (!targetFile || workspace.files[targetFile] === undefined) {
        appendOutput(targetFile ? `No such Python file: ${targetFile}` : "No file is open. Select a Python file first.", "stderr");
        return;
      }
      if (runState === "loading" || runState === "running" || packageBusy) {
        appendOutput("Wait for the current run or package installation to finish.", "stderr");
        return;
      }
      runCode("terminal", targetFile);
      return;
    }

    if (commandName === "ls" || commandName === "dir") {
      appendOutput(fileNames.join("    ") || "No Python files.", "stdout");
      return;
    }
    if (commandName === "pwd") {
      const projectPath = projectName.toLowerCase().trim().replace(/\s+/g, "-") || "project";
      appendOutput(`/workspace/${projectPath}`, "stdout");
      return;
    }
    if (commandName === "cat") {
      const fileName = args[0];
      if (fileName && workspace.files[fileName] !== undefined) appendOutput(workspace.files[fileName], "stdout");
      else appendOutput(`Usage: cat <file.py>  ·  File not found: ${fileName ?? "(missing filename)"}`, "stderr");
      return;
    }
    if (commandName === "echo") {
      appendOutput(args.join(" "), "stdout");
      return;
    }
    if (commandName === "pip" && args[0]?.toLowerCase() === "list") {
      appendOutput(packages.length ? packages.join("\n") : "No packages added to this workspace yet.", "stdout");
      return;
    }
    if ((commandName === "pip" && args[0]?.toLowerCase() === "install") || commandName === "install") {
      const packageName = (commandName === "pip" ? args.slice(1) : args).join(" ").trim();
      if (!packageName) {
        appendOutput("Usage: pip install <package>  ·  e.g. pip install numpy", "stderr");
        return;
      }
      if (packageBusy || runState === "loading" || runState === "running") {
        appendOutput("Wait for the current run or package installation to finish.", "stderr");
        return;
      }
      if (packages.includes(packageName)) {
        appendOutput(`${packageName} is already in this workspace.`, "system");
        return;
      }
      appendOutput(`Installing ${packageName} into the browser runtime…`, "system");
      installPackage(packageName);
      return;
    }
    if (commandName === "pip" && args[0]?.toLowerCase() === "uninstall") {
      const packageName = args[1];
      if (!packageName || !packages.includes(packageName)) {
        appendOutput(`Package not found in this workspace: ${packageName ?? "(missing name)"}`, "stderr");
        return;
      }
      removePackage(packageName);
      appendOutput(`Removed ${packageName} from the workspace package list. Refresh to unload it from the current runtime.`, "system");
      return;
    }
    if (commandName === "help") {
      appendOutput("PyCove uses a browser-backed Python runtime, not a full OS shell. Simple input() calls collect values in browser prompts before execution, not interactively in the terminal. Commands: run [file.py] · python [file.py] · pip install <package> · pip uninstall <package> · pip list · ls · pwd · cat <file.py> · echo <text> · clear · help", "stdout");
      return;
    }
    appendOutput(`Command not found: ${parts[0]}. Type help to see commands available in this browser terminal.`, "stderr");
  };

  useEffect(() => {
    const handleShortcuts = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
          setSaveLabel("Saved in this browser");
        } catch { setSaveLabel("Storage unavailable"); }
      }
      if (modifier && event.key === "ArrowLeft" && !(event.target instanceof HTMLElement && event.target.closest(".package-modal"))) {
        event.preventDefault();
        if (runState === "loading" || runState === "running") stopRun();
        else runCode();
      }
      if (modifier && event.code === "Backquote") {
        event.preventDefault();
        setTerminalVisible((visible) => !visible);
      }
      if (event.key === "Escape" && packageManagerOpen) setPackageManagerOpen(false);
    };
    window.addEventListener("keydown", handleShortcuts);
    return () => window.removeEventListener("keydown", handleShortcuts);
  }, [packageManagerOpen, runCode, runState, stopRun, workspace]);

  const handleClear = () => setConsoleLines([]);
  const hasProblems = consoleLines.some((line) => line.kind === "stderr");
  const activeThemeLabel = themes.find((item) => item.id === theme)?.label ?? "VS Code Dark";
  const isRunning = runState === "loading" || runState === "running";

  return (
    <div className="ide-shell" data-theme={theme}>
      <header className="topbar">
        <button className="brand" onClick={() => setSidebarOpen((open) => !open)} aria-label="Toggle Explorer">
          <span className="brand-mark"><Code2 size={17} strokeWidth={2.5} /></span><span className="brand-name">pycove</span>
        </button>
        <div className="topbar-divider" />
        <div className="project-crumb" title="Double-click to rename project" onDoubleClick={renameProject}><FolderOpen size={15} /><span>{projectName}</span><ChevronDown size={13} /></div>
        <div className="topbar-spacer" />
        <div className="save-indicator"><span className="save-dot" />{saveLabel}</div>
        <button className="top-icon-button" title="Download current file" onClick={() => downloadText(workspace.activeFile, activeCode)}><Download size={16} /></button>
        <button className="top-icon-button" title="Python packages" onClick={() => setPackageManagerOpen(true)}><Package size={16} /></button>
        <button className="top-icon-button terminal-toggle" title={`${terminalVisible ? "Hide" : "Show"} terminal · Ctrl+~`} onClick={() => setTerminalVisible((visible) => !visible)}><TerminalSquare size={16} /><span>Terminal</span></button>
        <label className="theme-picker" title={`Theme: ${activeThemeLabel}`}><Palette size={15} /><select aria-label="Choose theme" value={theme} onChange={(event) => setTheme(event.target.value as ThemeKey)}>{themes.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <button className="top-icon-button" title="Restore starter files" onClick={resetWorkspace}><Settings2 size={16} /></button>
        <div className="topbar-divider topbar-divider-small" />
        <button className={`run-button ${isRunning ? "is-running" : ""}`} onClick={isRunning ? stopRun : () => runCode()} disabled={!isRunning && packageBusy} title={packageBusy ? "Wait for package installation to finish" : "Run Python · Ctrl+←"}>
          {isRunning ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          <span>{runState === "loading" ? "Starting…" : runState === "running" ? "Stop" : packageBusy ? "Installing…" : "Run"}</span>
          <kbd>Ctrl+←</kbd>
        </button>
      </header>

      <div className="ide-body">
        <nav className="activity-bar" aria-label="Workspace tools">
          <button className={`activity-button ${sidebarOpen ? "active" : ""}`} onClick={() => setSidebarOpen((open) => !open)} aria-label="Toggle file explorer" title="Explorer"><Files size={20} /></button>
          <button className="activity-button" onClick={() => document.querySelector<HTMLTextAreaElement>(".code-textarea")?.focus()} aria-label="Focus editor" title="Focus editor"><Search size={19} /></button>
          <div className="activity-spacer" />
          <button className="activity-button activity-python" onClick={() => setPackageManagerOpen(true)} title="Manage Python packages"><Package size={18} /></button>
          <button className={`activity-button ${terminalVisible ? "activity-terminal-active" : ""}`} onClick={() => setTerminalVisible((visible) => !visible)} aria-label={`${terminalVisible ? "Hide" : "Show"} terminal`} title="Terminal · Ctrl+~"><TerminalSquare size={18} /></button>
        </nav>

        <aside className={`explorer ${sidebarOpen ? "explorer-open" : "explorer-closed"}`}>
          <div className="explorer-heading"><span>Explorer</span><button className="subtle-icon" onClick={createFile} title="New Python file"><Plus size={16} /></button></div>
          <div className="project-heading">
            <button className="project-heading-toggle" onClick={() => setProjectExpanded((expanded) => !expanded)} aria-expanded={projectExpanded}><ChevronDown size={13} className={projectExpanded ? "project-chevron-open" : "project-chevron-closed"} /><span>{projectName.toUpperCase()}</span></button>
            <button className="project-rename" onClick={renameProject} aria-label="Rename project folder" title="Rename project folder"><Pencil size={12} /></button>
          </div>
          {projectExpanded && <div className="file-list">
            {fileNames.map((name) => (
              <div key={name} className={`file-row ${workspace.activeFile === name ? "file-row-active" : ""}`}>
                <button className="file-open" onClick={() => selectFile(name)}><FileCode2 size={15} className="python-file-icon" /><span>{name}</span>{workspace.activeFile === name && <span className="file-active-dot" />}</button>
                <button className="file-rename" onClick={() => renameFile(name)} aria-label={`Rename ${name}`} title={`Rename ${name}`}><Pencil size={12} /></button>
                <button className="file-delete" onClick={() => deleteFile(name)} aria-label={`Delete ${name}`} title={`Delete ${name}`} disabled={fileNames.length <= 1}><Trash2 size={13} /></button>
              </div>
            ))}
            <button className="add-file-row" onClick={createFile}><Plus size={14} /><span>New file</span></button>
          </div>}
          <div className="explorer-bottom">
            <div className="starter-caption"><span>WORKSPACE FILES</span><span className="starter-count">{fileNames.length}</span></div>
            <div className="starter-note">Files auto-save in this browser. Add, edit, download, or remove them as you work.</div>
            <button className="package-shortcut-card" onClick={() => setPackageManagerOpen(true)}><span className="runtime-card-icon"><Package size={15} /></span><span className="runtime-copy"><strong>Python packages</strong><span>{packages.length ? `${packages.length} added · click to manage` : "Add compatible packages"}</span></span><ChevronDown size={13} /></button>
            <div className="runtime-card"><div className="runtime-card-icon"><Zap size={15} /></div><div className="runtime-copy"><strong>Python in browser</strong><span>{runtimeReady ? "Runtime ready · Python 3.12" : "WebAssembly · no setup"}</span></div><span className={`runtime-status ${runtimeReady ? "runtime-status-ready" : ""}`} /></div>
          </div>
        </aside>

        <main className="workspace-main">
          <div className="editor-tabs-row" role="tablist" aria-label="Open Python files">
            {openFiles.map((name) => <div className={`editor-tab ${workspace.activeFile === name ? "editor-tab-active" : ""}`} key={name}>
              <button className="editor-tab-select" role="tab" aria-selected={workspace.activeFile === name} onClick={() => selectFile(name)}><FileCode2 size={15} className="python-file-icon" /><span>{name}</span></button>
              <button className="editor-tab-close" onClick={() => closeFileTab(name)} aria-label={`Close ${name}`} title={`Close ${name}`}><X size={12} /></button>
            </div>)}
            {!openFiles.length && <span className="editor-tabs-empty">No open files</span>}
          </div>

          <section className="editor-region" aria-label="Python code editor">
            {workspace.activeFile && workspace.files[workspace.activeFile] !== undefined ? <CodeEditor value={activeCode} onChange={updateCode} onRun={runCode} onCursorChange={(line, column) => setCursorPosition({ line, column })} fileName={workspace.activeFile} /> : <div className="editor-no-file">No file open. Choose one in Explorer or create a Python file.</div>}
            {workspace.activeFile && <div className="editor-hint"><span className="hint-key">Ctrl</span><span className="hint-key">←</span><span>to run</span><span className="hint-separator">·</span><span>Ctrl+S saves</span></div>}
          </section>

          {terminalVisible && <section className="terminal-panel" aria-label="Terminal">
            <div className="terminal-topbar">
              <div className="terminal-tabs">
                <button className={`terminal-tab ${activePanel === "terminal" ? "terminal-tab-active" : ""}`} onClick={() => setActivePanel("terminal")}><TerminalSquare size={14} />Terminal</button>
                <button className={`terminal-tab ${activePanel === "problems" ? "terminal-tab-active" : ""}`} onClick={() => setActivePanel("problems")}><AlertCircle size={14} />Problems{hasProblems && <span className="problem-count">1</span>}</button>
              </div>
              <div className="terminal-actions"><span className="terminal-label">{activePanel === "terminal" ? "OUTPUT" : "DIAGNOSTICS"}</span><button className="subtle-icon" onClick={handleClear} title="Clear output"><Trash2 size={14} /></button><button className="subtle-icon" onClick={() => setTerminalVisible(false)} title="Hide terminal · Ctrl+~"><X size={15} /></button></div>
            </div>
            <div className="terminal-command-row"><span className="terminal-command-prompt">❯</span><input value={commandInput} onChange={(event) => setCommandInput(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); submitTerminalCommand(commandInput); }
              if (event.key === "ArrowUp" && commandHistory.length) { event.preventDefault(); const next = Math.max(0, historyIndex < 0 ? commandHistory.length - 1 : historyIndex - 1); setHistoryIndex(next); setCommandInput(commandHistory[next]); }
              if (event.key === "ArrowDown" && historyIndex >= 0) { event.preventDefault(); const next = historyIndex + 1; if (next >= commandHistory.length) { setHistoryIndex(-1); setCommandInput(""); } else { setHistoryIndex(next); setCommandInput(commandHistory[next]); } }
            }} aria-label="Terminal command" placeholder="Type a command here · run to execute active file" autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <span className="terminal-command-hint">Enter ↵</span>
            </div>
            <div className="terminal-content" ref={outputRef}>
              {activePanel === "problems" ? (
                hasProblems ? <div className="problem-empty"><AlertCircle size={15} />Runtime error details are shown in Terminal.</div> : <div className="problem-empty"><Check size={15} />No problems detected</div>
              ) : consoleLines.length ? (
                <div className="output-lines">{consoleLines.map((line) => <div key={line.id} className={`output-line output-${line.kind}`}>{line.kind === "command" && <span className="prompt-chevron">›</span>}{line.text}</div>)}{runState === "loading" && <div className="output-line output-system"><span className="terminal-spinner" />Preparing Python and workspace packages…</div>}{runState === "running" && <div className="output-line output-system"><span className="terminal-spinner" />Running your program…</div>}</div>
              ) : null}
            </div>
            <div className="terminal-status"><span className="terminal-status-dot" />{runState === "loading" ? "Preparing runtime" : runState === "running" ? "Executing" : runState === "error" ? "Finished with errors" : runState === "done" ? "Process finished" : packageBusy ? "Installing package" : "Terminal ready"}<span className="terminal-status-spacer" /><Clock3 size={12} /><span>{runtimeReady ? "Python 3.12 · WebAssembly" : "Python 3.12 · first run downloads runtime"}</span></div>
          </section>}

          <footer className="statusbar"><div className="status-left"><span className="status-branch"><Code2 size={13} />main</span><span><Circle size={10} />{fileNames.length}</span><span><AlertCircle size={12} />{hasProblems ? "1" : "0"}</span></div><div className="status-right"><span>Ln {cursorPosition.line}, Col {cursorPosition.column}</span><span>Spaces: 4</span><span>UTF-8</span><span>Python 3</span><button className="status-terminal-toggle" onClick={() => setTerminalVisible((visible) => !visible)}><TerminalSquare size={12} />{terminalVisible ? "Hide terminal" : "Show terminal"} · Ctrl+~</button><span className="status-cloud"><Zap size={12} />Browser runtime</span></div></footer>
        </main>
      </div>

      <PackageManager open={packageManagerOpen} packages={packages} statuses={packageStatuses} onInstall={installPackage} onRemove={removePackage} onClose={() => setPackageManagerOpen(false)} />
    </div>
  );
}
