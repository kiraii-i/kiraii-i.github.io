import {
  AlertCircle,
  Check,
  ChevronDown,
  Circle,
  Clock3,
  Code2,
  Copy,
  Download,
  Ellipsis,
  FolderOpen,
  Maximize2,
  Minimize2,
  Package,
  Pencil,
  Palette,
  Play,
  Plus,
  Search,
  Square,
  TerminalSquare,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from "react";
import { strToU8, zipSync } from "fflate";
import CodeEditor from "@/components/CodeEditor";
import PackageManager from "@/components/PackageManager";
import {
  createPythonWorker,
  packageIdentity,
  type PackageStatus,
} from "@/lib/pythonRuntime";
import {
  C_LIBRARY_CATALOG,
} from "@/lib/cRuntime";
import {
  compileAndRunNative,
  languageForFile,
  nativeStarter,
  NATIVE_PROFILES,
  type NativeLanguage,
} from "@/lib/nativeRuntime";

type WorkspaceFiles = Record<string, string>;
type OutputKind = "command" | "stdout" | "stderr" | "result" | "system" | "files";
type OutputLine = { id: number; text: string; kind: OutputKind; files?: string[] };
type RunState =
  "idle" | "loading" | "running" | "waiting-input" | "done" | "error";
type ThemeKey = "dark" | "light";

const STORAGE_KEY = "devlab.workspace.v3";
const PACKAGES_KEY = "devlab.python-packages.v1";
const C_LIBRARIES_KEY = "devlab.c-libraries.v1";
const THEME_KEY = "devlab.theme.v3";
const PROJECT_NAME_KEY = "devlab.project-name.v3";
const OUTPUT_WIDTH_KEY = "devlab.output-width.v1";
const LEGACY_STORAGE_KEYS = {
  workspace: "pycode.workspace.v2",
  packages: "pycode.packages.v2",
  theme: "pycode.theme.v2",
  projectName: "pycode.project-name.v2",
};
const themes: { id: ThemeKey; label: string }[] = [
  { id: "dark", label: "AMOLED Dark" },
  { id: "light", label: "Light" },
];
const starterFiles: WorkspaceFiles = {
  "main.py": `print("Hello World")\n`,
  "main.c": `#include <stdio.h>\n\nint main(void) {\n    printf("Hello from C!\\n");\n    return 0;\n}\n`,
  "main.cpp": nativeStarter("cpp", "main.cpp"),
  "main.cs": nativeStarter("csharp", "main.cs"),
};

function readMigratedStorage(key: string, legacyKey?: string) {
  try {
    const current = window.localStorage.getItem(key);
    if (current !== null) return current;
    if (!legacyKey) return null;
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy !== null) window.localStorage.setItem(key, legacy);
    return legacy;
  } catch {
    return null;
  }
}

function readSavedWorkspace(): { files: WorkspaceFiles; activeFile: string } {
  if (typeof window === "undefined")
    return { files: starterFiles, activeFile: "main.py" };
  try {
    const saved = readMigratedStorage(
      STORAGE_KEY,
      LEGACY_STORAGE_KEYS.workspace,
    );
    if (saved) {
      const parsed = JSON.parse(saved) as {
        files?: WorkspaceFiles;
        activeFile?: string;
      };
      if (parsed.files && Object.keys(parsed.files).length > 0) {
        const files = { ...parsed.files };
        if (!Object.keys(files).some((name) => languageForFile(name) === "c")) {
          files["main.c"] = starterFiles["main.c"];
        }
        const activeFile =
          parsed.activeFile && files[parsed.activeFile] !== undefined
            ? parsed.activeFile
            : Object.keys(files)[0];
        return { files, activeFile };
      }
    }
  } catch {
    /* Storage can be disabled; the editor still works in memory. */
  }
  return { files: starterFiles, activeFile: "main.py" };
}

function readSavedPackages(): string[] {
  try {
    const saved = readMigratedStorage(
      PACKAGES_KEY,
      LEGACY_STORAGE_KEYS.packages,
    );
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function readSavedCLibraries(): string[] {
  try {
    const saved = readMigratedStorage(C_LIBRARIES_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    const available = new Set(C_LIBRARY_CATALOG.map((library) => library.id));
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is string =>
            typeof item === "string" && available.has(item),
        )
      : [];
  } catch {
    return [];
  }
}

function readSavedTheme(): ThemeKey {
  try {
    const saved = readMigratedStorage(
      THEME_KEY,
      LEGACY_STORAGE_KEYS.theme,
    ) as ThemeKey | null;
    if (saved && themes.some((theme) => theme.id === saved)) return saved;
  } catch {
    /* Use the selected project default. */
  }
  return "light";
}

function readSavedOutputWidth(): number {
  try {
    const saved = Number(window.localStorage.getItem(OUTPUT_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= 30 && saved <= 70 ? saved : 50;
  } catch {
    return 50;
  }
}

function readSavedProjectName(): string {
  if (typeof window === "undefined") return "Project";
  try {
    const saved = readMigratedStorage(
      PROJECT_NAME_KEY,
      LEGACY_STORAGE_KEYS.projectName,
    )?.trim();
    if (saved) return saved;
  } catch {
    /* Use the default project label. */
  }
  return "Project";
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

const NERD_GLYPHS = {
  c: "\ue771",
  cpp: "\ue7b2",
  csharp: "\ue7b2",
  cloud: "\uebaa",
  file: "\uf4a5",
  folder: "\uf4d3",
  markdown: "\uf15c",
  python: "\ue73c",
};

function NerdIcon({ glyph, className = "" }: { glyph: string; className?: string }) {
  return <span className={`nerd-icon ${className}`.trim()} aria-hidden="true">{glyph}</span>;
}

function getNerdFileIcon(name: string) {
  const extension = name.toLowerCase().split(".").pop() ?? "";
  if (extension === "py") return { glyph: NERD_GLYPHS.python, kind: "python" };
  if (extension === "c") return { glyph: NERD_GLYPHS.c, kind: "c" };
  if (extension === "cpp") return { glyph: NERD_GLYPHS.cpp, kind: "cpp" };
  if (extension === "cs") return { glyph: NERD_GLYPHS.csharp, kind: "csharp" };
  if (extension === "md") return { glyph: NERD_GLYPHS.markdown, kind: "markdown" };
  return { glyph: NERD_GLYPHS.file, kind: "file" };
}

function LanguageFileIcon({ name }: { name: string }) {
  const language = languageForFile(name);
  const isPython = language === "python";
  const glyph = isPython ? NERD_GLYPHS.python : language === "c" ? NERD_GLYPHS.c : language === "csharp" ? NERD_GLYPHS.csharp : NERD_GLYPHS.cpp;
  const label = language === "python" ? "Python" : language === "c" ? "C" : language === "cpp" ? "C++" : language === "csharp" ? "C#" : "Source";
  return <span className={`language-file-icon nerd-icon ${isPython ? "python-file-icon" : "c-file-icon"}`} role="img" aria-label={`${label} file`}>{glyph}</span>;
}

function getPythonErrorLine(text: string): number | null {
  const fileLine = /File\s+["'][^"']+["'],\s*line\s+(\d+)/.exec(text);
  const match = fileLine ?? /(?:line|Line)\s+(\d+)/.exec(text);
  return match ? Number(match[1]) : null;
}

function getPythonInputPrompts(source: string): string[] {
  const codeOnly = source.replace(
    /#[^\n]*|(?:[rRuUfFbB]{0,2})?"""[\s\S]*?"""|(?:[rRuUfFbB]{0,2})?'''[\s\S]*?'''|(?:[rRuUfFbB]{0,2})?"(?:\\.|[^"\\])*"|(?:[rRuUfFbB]{0,2})?'(?:\\.|[^'\\])*'/g,
    (part) => part.replace(/[^\n]/g, " "),
  );
  const prompts: string[] = [];
  for (const match of codeOnly.matchAll(/\binput\s*\(/g)) {
    const start = (match.index ?? 0) + match[0].length;
    const literal =
      /^\s*(?:[rRuUfFbB]{0,2})?("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/s.exec(
        source.slice(start),
      );
    const rawPrompt = literal?.[1];
    const prompt = rawPrompt
      ?.slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\([\\'"])/g, "$1");
    prompts.push(prompt?.trim() || `Python input ${prompts.length + 1}`);
  }
  return prompts;
}

function formatPythonTraceback(
  errorText: string,
  line: number | null,
  code: string,
  cell: number,
) {
  const cleaned = errorText.trim();
  const errorMatch = /([A-Za-z_]\w*(?:Error|Exception|Warning)):\s*(.*)$/m.exec(
    cleaned,
  );
  const errorType = errorMatch?.[1] ?? "PythonError";
  const message = errorMatch?.[2] ?? cleaned.replace(/^.*:\s*/s, "");
  const lineNumber = line ?? 1;
  const sourceLine =
    code.split("\n")[lineNumber - 1]?.trim() || "(source line unavailable)";
  return [
    "---------------------------------------------------------------------------",
    `${errorType}                                 Traceback (most recent call last)`,
    `Cell In[${cell}], line ${lineNumber}`,
    `----> ${lineNumber} ${sourceLine}`,
    "",
    `${errorType}: ${message}`,
  ].join("\n");
}

export default function Home() {
  const [workspace, setWorkspace] = useState(readSavedWorkspace);
  const [projectName, setProjectName] = useState(readSavedProjectName);
  const [openFiles, setOpenFiles] = useState<string[]>(() =>
    Object.keys(workspace.files),
  );
  const [projectExpanded, setProjectExpanded] = useState(true);
  const [packages, setPackages] = useState(readSavedPackages);
  const [cLibraries, setCLibraries] = useState(readSavedCLibraries);
  const [packageStatuses, setPackageStatuses] = useState<
    Record<string, PackageStatus>
  >({});
  const [theme, setTheme] = useState<ThemeKey>(readSavedTheme);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [workspaceFilesVisible, setWorkspaceFilesVisible] = useState(true);
  const [terminalVisible, setTerminalVisible] = useState(true);
  const [packageManagerOpen, setPackageManagerOpen] = useState(false);
  const [runState, setRunState] = useState<RunState>("idle");
  const [errorLine, setErrorLine] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [searchIndex, setSearchIndex] = useState(0);
  const [pendingInputPrompts, setPendingInputPrompts] = useState<
    string[] | null
  >(null);
  const [pendingInputIndex, setPendingInputIndex] = useState(0);
  const [pendingInputValue, setPendingInputValue] = useState("");
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 });
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [localRuntimeStatus, setLocalRuntimeStatus] = useState<Awaited<ReturnType<NonNullable<Window["devlabRuntime"]>["getStatus"]>> | null>(null);
  const [consoleLines, setConsoleLines] = useState<OutputLine[]>([]);
  const [compiledArtifacts, setCompiledArtifacts] = useState<
    Record<string, string>
  >({});
  const [activePanel, setActivePanel] = useState<"terminal" | "output" | "problems">("output");
  const [saveLabel, setSaveLabel] = useState("Saved in this browser");
  const [commandInput, setCommandInput] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [outputPanelWidth, setOutputPanelWidth] = useState(readSavedOutputWidth);
  const [terminalFindOpen, setTerminalFindOpen] = useState(false);
  const [terminalFindQuery, setTerminalFindQuery] = useState("");
  const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
  const [terminalNotice, setTerminalNotice] = useState("");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteQuery, setCommandPaletteQuery] = useState("");
  const workerRef = useRef<ReturnType<typeof createPythonWorker> | null>(null);
  const terminalResizeStart = useRef<{
    x: number;
    y: number;
    width: number;
    containerWidth: number;
    containerHeight: number;
  } | null>(null);
  const outputId = useRef(0);
  const executionCount = useRef(0);
  const outputRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const pendingRunRef = useRef<{
    code: string;
    targetFile: string;
    source: "toolbar" | "terminal";
    prompts: string[];
  } | null>(null);
  const pendingInputValuesRef = useRef<string[]>([]);
  const activeCode = workspace.files[workspace.activeFile] ?? "";
  const workspacePath = `/workspace/${projectName.toLowerCase().trim().replace(/\s+/g, "-") || "project"}`;
  const fileNames = useMemo(
    () => Object.keys(workspace.files).sort((a, b) => a.localeCompare(b)),
    [workspace.files],
  );
  const packageBusy = Object.values(packageStatuses).some(
    (status) => status.state === "installing",
  );
  const displayedConsoleLines = useMemo(() => {
    const query = terminalFindQuery.trim().toLocaleLowerCase();
    return terminalFindOpen && query
      ? consoleLines.filter((line) => line.text.toLocaleLowerCase().includes(query))
      : consoleLines;
  }, [consoleLines, terminalFindOpen, terminalFindQuery]);
  const terminalMaximized = outputPanelWidth >= 70;

  const appendOutput = useCallback((text: string, kind: OutputKind) => {
    if (!text) return;
    setConsoleLines((current) => [
      ...current,
      { id: ++outputId.current, text, kind },
    ]);
  }, []);

  const appendFileList = (files: string[]) => {
    if (!files.length) {
      appendOutput("No source files.", "stdout");
      return;
    }
    setConsoleLines((current) => [
      ...current,
      {
        id: ++outputId.current,
        text: files.join("    "),
        kind: "files",
        files,
      },
    ]);
  };

  const downloadProject = () => {
    const archiveFiles: Record<string, Uint8Array> = {};
    for (const [name, code] of Object.entries(workspace.files))
      archiveFiles[name] = strToU8(code);
    archiveFiles["project.json"] = strToU8(
      JSON.stringify({ name: projectName }, null, 2),
    );
    const archive = zipSync(archiveFiles, { level: 6 });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([archive], { type: "application/zip" }),
    );
    link.download = `${projectName.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "project"}.zip`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleSourceFilesOpen = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files ?? []).filter((file) =>
      /\.(py|c|cpp|cs)$/i.test(file.name),
    );
    event.target.value = "";
    if (!files.length) return;
    try {
      const importedEntries = await Promise.all(
        files.map(async (file) => [file.name, await file.text()] as const),
      );
      const imported = Object.fromEntries(importedEntries) as WorkspaceFiles;
      const activeFile = files[0].name;
      setWorkspace((current) => ({
        files: { ...current.files, ...imported },
        activeFile,
      }));
      setOpenFiles((current) => [
        ...current,
        ...files
          .map((file) => file.name)
          .filter((name) => !current.includes(name)),
      ]);
      setConsoleLines([]);
      setSaveLabel(
        `${files.length} source file${files.length === 1 ? "" : "s"} opened`,
      );
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Could not open the selected source files.",
      );
    }
  };

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const session = createPythonWorker();
    session.worker.onmessage = (
      event: MessageEvent<{
        type: string;
        action?: string;
        text?: string;
        state?: PackageStatus["state"];
        packageName?: string;
        message?: string;
        code?: string;
        cell?: number;
      }>,
    ) => {
      const message = event.data;
      if (message.type === "runtime-ready") setRuntimeReady(true);
      if (
        message.type === "status" &&
        message.action === "run" &&
        message.text === "loading"
      )
        setRunState("loading");
      if (
        message.type === "status" &&
        message.action === "run" &&
        message.text === "running"
      )
        setRunState("running");
      if (message.type === "stdout") appendOutput(message.text ?? "", "stdout");
      if (message.type === "stderr") appendOutput(message.text ?? "", "stderr");
      if (message.type === "result") appendOutput(message.text ?? "", "result");
      if (message.type === "done") setRunState("done");
      if (message.type === "error") {
        const errorText = message.text ?? "Python raised an error.";
        const line = getPythonErrorLine(errorText);
        setErrorLine(line);
        appendOutput(
          formatPythonTraceback(
            errorText,
            line,
            message.code ?? "",
            message.cell ?? executionCount.current,
          ),
          "stderr",
        );
        setRunState("error");
      }
      if (
        message.type === "package-status" &&
        message.packageName &&
        message.state
      ) {
        const packageName = message.packageName;
        const status: PackageStatus = {
          state: message.state,
          message: message.message,
        };
        setPackageStatuses((current) => ({
          ...current,
          [packageName]: status,
        }));
        if (message.state === "installed") {
          setPackages((current) =>
            current.some(
              (item) => packageIdentity(item) === packageIdentity(packageName),
            )
              ? current
              : [...current, packageName],
          );
          appendOutput(`Package ready: ${packageName}`, "system");
        }
        if (message.state === "error") {
          appendOutput(
            `Could not install ${packageName}: ${message.message ?? "Package installation failed."}`,
            "stderr",
          );
        }
      }
    };
    session.worker.onerror = (event: ErrorEvent) => {
      appendOutput(
        event.message ||
          "The Python runtime could not start. Check your connection and try again.",
        "stderr",
      );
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
      } catch {
        setSaveLabel("Storage unavailable");
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [workspace]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PACKAGES_KEY, JSON.stringify(packages));
    } catch {
      /* Package list remains available for this session. */
    }
  }, [packages]);

  useEffect(() => {
    try {
      window.localStorage.setItem(C_LIBRARIES_KEY, JSON.stringify(cLibraries));
    } catch {
      /* Selected C headers remain active for this browser session. */
    }
  }, [cLibraries]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* Theme remains active for this session. */
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PROJECT_NAME_KEY, projectName);
    } catch {
      /* Project name remains available for this session. */
    }
  }, [projectName]);

  useEffect(() => {
    try {
      window.localStorage.setItem(OUTPUT_WIDTH_KEY, String(outputPanelWidth));
    } catch {
      /* Resizing remains available for the current session. */
    }
  }, [outputPanelWidth]);

  useEffect(() => {
    if (outputRef.current)
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [consoleLines]);

  useEffect(() => () => workerRef.current?.dispose(), []);

  const updateCode = useCallback((code: string) => {
    setSaveLabel("Saving…");
    setWorkspace((current) => ({
      ...current,
      files: { ...current.files, [current.activeFile]: code },
    }));
  }, []);

  const searchMatches = useMemo(() => {
    if (!searchQuery) return [] as number[];
    const matches: number[] = [];
    let cursor = 0;
    while (cursor < activeCode.length) {
      const found = activeCode.indexOf(searchQuery, cursor);
      if (found === -1) break;
      matches.push(found);
      cursor = found + Math.max(1, searchQuery.length);
    }
    return matches;
  }, [activeCode, searchQuery]);

  const focusSearchMatch = (index: number) => {
    const start = searchMatches[index];
    if (start === undefined) return;
    const textarea =
      document.querySelector<HTMLTextAreaElement>(".code-textarea");
    textarea?.focus();
    textarea?.setSelectionRange(start, start + searchQuery.length);
    setSearchIndex(index);
  };

  const findNext = (direction = 1) => {
    if (!searchMatches.length) return;
    const next =
      (searchIndex + direction + searchMatches.length) % searchMatches.length;
    focusSearchMatch(next);
  };

  const replaceCurrent = () => {
    const textarea =
      document.querySelector<HTMLTextAreaElement>(".code-textarea");
    if (!textarea || !searchQuery) return;
    const selected = activeCode.slice(
      textarea.selectionStart,
      textarea.selectionEnd,
    );
    if (selected !== searchQuery) {
      findNext();
      return;
    }
    const start = textarea.selectionStart;
    const nextCode = `${activeCode.slice(0, start)}${replaceQuery}${activeCode.slice(start + searchQuery.length)}`;
    updateCode(nextCode);
    requestAnimationFrame(() =>
      focusSearchMatch(
        Math.min(searchIndex, Math.max(0, searchMatches.length - 1)),
      ),
    );
  };

  const replaceAll = () => {
    if (!searchQuery || !searchMatches.length) return;
    updateCode(activeCode.split(searchQuery).join(replaceQuery));
    setSearchIndex(0);
  };

  const selectFile = (name: string) => {
    setOpenFiles((current) =>
      current.includes(name) ? current : [...current, name],
    );
    setWorkspace((current) => ({ ...current, activeFile: name }));
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const createFile = () => {
    const rawName = window.prompt("Name your Python, C, C++ or C# file", "new_file.cpp");
    if (!rawName) return;
    const name = rawName.trim();
    if (!/^[a-zA-Z0-9_-]+\.(py|c|cpp|cs)$/.test(name)) {
      window.alert(
        "Use a simple filename ending in .py, .c, .cpp or .cs.",
      );
      return;
    }
    if (workspace.files[name]) {
      window.alert("A file with that name already exists.");
      return;
    }
    setOpenFiles((current) => [...current, name]);
    setWorkspace((current) => ({
      activeFile: name,
      files: {
        ...current.files,
        [name]: languageForFile(name) === "python" ? `# ${name}\n\n` : nativeStarter(languageForFile(name) as NativeLanguage, name),
      },
    }));
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const deleteFile = (name: string) => {
    if (fileNames.length <= 1) {
      window.alert("Keep at least one source file in your workspace.");
      return;
    }
    if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return;
    const nextFiles = { ...workspace.files };
    delete nextFiles[name];
    const nextOpenFiles = openFiles.filter((file) => file !== name);
    let nextActive = workspace.activeFile;
    if (nextActive === name || nextFiles[nextActive] === undefined)
      nextActive = nextOpenFiles.at(-1) ?? Object.keys(nextFiles).sort()[0];
    if (nextActive && !nextOpenFiles.includes(nextActive))
      nextOpenFiles.push(nextActive);
    setOpenFiles(nextOpenFiles);
    setWorkspace({ files: nextFiles, activeFile: nextActive });
    setCursorPosition({ line: 1, column: 1 });
    setConsoleLines([]);
  };

  const renameProject = () => {
    const value = window.prompt("Rename project folder", projectName);
    if (value === null) return;
    const nextName = value.trim();
    if (
      !nextName ||
      nextName.length > 48 ||
      /[\\/\u0000-\u001f]/.test(nextName)
    ) {
      window.alert("Enter a project name up to 48 characters without slashes.");
      return;
    }
    setProjectName(nextName);
  };

  const renameFile = (oldName: string) => {
    const value = window.prompt("Rename source file", oldName);
    if (value === null) return;
    const newName = value.trim();
    if (!/^[a-zA-Z0-9_-]+\.(py|c|cpp|cs)$/.test(newName)) {
      window.alert(
        "Use a simple filename ending in .py, .c, .cpp or .cs.",
      );
      return;
    }
    if (newName === oldName) return;
    if (workspace.files[newName] !== undefined) {
      window.alert("A file with that name already exists.");
      return;
    }
    const nextFiles = {
      ...workspace.files,
      [newName]: workspace.files[oldName],
    };
    if (languageForFile(oldName) !== "python" && languageForFile(oldName) !== "unknown") {
      const oldArtifact = oldName.replace(/\.[^.]+$/, "");
      const newArtifact = newName.replace(/\.[^.]+$/, "");
      setCompiledArtifacts((current) => {
        const next = { ...current };
        if (next[oldArtifact]) {
          next[newArtifact] = next[oldArtifact];
          delete next[oldArtifact];
        }
        return next;
      });
    }
    delete nextFiles[oldName];
    setWorkspace((current) => ({
      ...current,
      files: nextFiles,
      activeFile: current.activeFile === oldName ? newName : current.activeFile,
    }));
    setOpenFiles((current) =>
      current.map((file) => (file === oldName ? newName : file)),
    );
  };

  const closeFileTab = (name: string) => {
    const nextOpenFiles = openFiles.filter((file) => file !== name);
    setOpenFiles(nextOpenFiles);
    if (workspace.activeFile === name) {
      setWorkspace((current) => ({
        ...current,
        activeFile: nextOpenFiles.at(-1) ?? "",
      }));
      setCursorPosition({ line: 1, column: 1 });
      setConsoleLines([]);
    }
  };

  const stopRun = () => {
    pendingRunRef.current = null;
    pendingInputValuesRef.current = [];
    setPendingInputPrompts(null);
    setPendingInputValue("");
    workerRef.current?.dispose();
    workerRef.current = null;
    setRuntimeReady(false);
    setRunState("idle");
    setPackageStatuses((current) => {
      const next: Record<string, PackageStatus> = {};
      Object.entries(current).forEach(([name, status]) => {
        if (status.state === "installing")
          next[name] = {
            state: "error",
            message: "Runtime stopped; retry installation.",
          };
        else if (status.state === "error") next[name] = status;
      });
      return next;
    });
    appendOutput("Execution stopped.", "system");
  };

  const executeCode = useCallback(
    (
      code: string,
      targetFile: string,
      inputValues: string[],
      source: "toolbar" | "terminal",
    ) => {
      setErrorLine(null);
      if (source === "toolbar") setConsoleLines([]);
      setActivePanel(source === "terminal" ? "terminal" : "output");
      setTerminalVisible(true);
      setRunState("loading");
      ensureWorker().worker.postMessage({
        type: "run",
        code,
        packages,
        inputValues,
        fileName: targetFile,
        cell: ++executionCount.current,
      });
    },
    [ensureWorker, packages],
  );

  const executeNative = useCallback(
    async (
      code: string,
      targetFile: string,
      buildOnly: boolean,
      source: "toolbar" | "terminal",
    ) => {
      setErrorLine(null);
      setActivePanel(source === "terminal" ? "terminal" : "output");
      setTerminalVisible(true);
      setRunState("loading");
      if (source === "toolbar") setConsoleLines([]);
      try {
        const language = languageForFile(targetFile);
        if (language === "python" || language === "unknown") throw new Error("Unsupported native source file.");
        const result = await compileAndRunNative(language, code);
        if (result.compilerOutput || result.compilerMessage)
          appendOutput(result.compilerOutput || result.compilerMessage, "stdout");
        if (result.compilerError || result.status !== "0") {
          appendOutput(result.compilerError || result.compilerMessage || `Compiler exited with status ${result.status}.`, "stderr");
          setRunState("error");
          return;
        }
        const artifact = targetFile.replace(/\.[^.]+$/, "");
        setCompiledArtifacts((current) => ({
          ...current,
          [artifact]: `${NATIVE_PROFILES[language].label} · ${new Date().toLocaleTimeString()}`,
        }));
        if (!buildOnly) {
          if (result.programOutput || result.programMessage)
            appendOutput(result.programOutput || result.programMessage, "stdout");
          if (result.programError) appendOutput(result.programError, "stderr");
          if (!result.programOutput && !result.programMessage && !result.programError)
            appendOutput("Program finished without output.", "system");
        }
        setRunState(
          result.programError || result.status !== "0" ? "error" : "done",
        );
      } catch (error) {
        appendOutput(
          error instanceof Error
            ? error.message
            : "Native compiler service is unavailable.",
          "stderr",
        );
        setRunState("error");
      }
    },
    [appendOutput, cLibraries],
  );

  const runCode = useCallback(
    (
      source: "toolbar" | "terminal" = "toolbar",
      targetFile = workspace.activeFile,
    ) => {
      if (
        runState === "loading" ||
        runState === "running" ||
        runState === "waiting-input" ||
        packageBusy
      )
        return;
      const code = workspace.files[targetFile];
      if (languageForFile(targetFile) !== "python" && languageForFile(targetFile) !== "unknown") {
        if (code === undefined) {
          appendOutput(`No such source file: ${targetFile}`, "stderr");
          return;
        }
        void executeNative(code, targetFile, false, source);
        return;
      }
      if (!targetFile || code === undefined) {
        appendOutput(
          targetFile
            ? `No such Python file: ${targetFile}`
            : "Open a Python file first.",
          "stderr",
        );
        return;
      }
      const inputPrompts = getPythonInputPrompts(code);
      if (inputPrompts.length) {
        pendingRunRef.current = {
          code,
          targetFile,
          source,
          prompts: inputPrompts,
        };
        pendingInputValuesRef.current = [];
        setPendingInputPrompts(inputPrompts);
        setPendingInputIndex(0);
        setPendingInputValue("");
        setActivePanel("terminal");
        setTerminalVisible(true);
        setRunState("waiting-input");
        if (source === "toolbar") setConsoleLines([]);
        return;
      }
      executeCode(code, targetFile, [], source);
    },
    [
      appendOutput,
      executeNative,
      executeCode,
      packageBusy,
      runState,
      workspace.activeFile,
      workspace.files,
    ],
  );

  const submitPythonInput = () => {
    if (!pendingInputPrompts) return;
    const prompt = pendingInputPrompts[pendingInputIndex] ?? "Input";
    const value = pendingInputValue;
    pendingInputValuesRef.current.push(value);
    appendOutput(`${prompt} ${value}`, "command");
    const nextIndex = pendingInputIndex + 1;
    if (nextIndex < pendingInputPrompts.length) {
      setPendingInputIndex(nextIndex);
      setPendingInputValue("");
      return;
    }
    const pending = pendingRunRef.current;
    const values = pendingInputValuesRef.current;
    pendingRunRef.current = null;
    pendingInputValuesRef.current = [];
    setPendingInputPrompts(null);
    setPendingInputValue("");
    if (pending)
      executeCode(pending.code, pending.targetFile, values, pending.source);
  };

  const installPackage = (packageName: string) => {
    if (packageBusy || runState === "loading" || runState === "running") return;
    const existing = packages.find(
      (item) => packageIdentity(item) === packageIdentity(packageName),
    );
    if (existing && existing !== packageName) {
      appendOutput(
        `${existing} is already configured. Remove it before choosing another version.`,
        "system",
      );
      return;
    }
    if (existing && packageStatuses[existing]?.state === "installing") return;
    if (existing && packageStatuses[existing]?.state === "installed") {
      appendOutput(`${existing} is already installed in this runtime.`, "system");
      return;
    }
    setPackages((current) =>
      current.some(
        (item) => packageIdentity(item) === packageIdentity(packageName),
      )
        ? current
        : [...current, packageName],
    );
    setPackageStatuses((current) => ({
      ...current,
      [packageName]: {
        state: "installing",
        message: "Preparing browser runtime…",
      },
    }));
    ensureWorker().worker.postMessage({ type: "install", packageName });
  };

  const removePackage = (packageName: string) => {
    if (runState === "loading" || runState === "running" || runState === "waiting-input") {
      appendOutput("Stop the current Python run before changing packages.", "stderr");
      return;
    }
    const status = packageStatuses[packageName];
    if (status?.state === "installing") return;
    const remaining = packages.filter((item) => item !== packageName);
    const needsRuntimeReset = !!status && runtimeReady && !!workerRef.current;
    if (
      needsRuntimeReset &&
      !window.confirm(
        `Removing ${packageName} rebuilds the Python runtime. Python variables and session state will be cleared. Continue?`,
      )
    )
      return;

    setPackages(remaining);
    setPackageStatuses((current) => {
      const next = { ...current };
      delete next[packageName];
      return next;
    });

    if (needsRuntimeReset) {
      workerRef.current?.dispose();
      workerRef.current = null;
      setRuntimeReady(false);
      setRunState("idle");
      if (remaining.length) {
        setPackageStatuses(
          Object.fromEntries(
            remaining.map((name) => [
              name,
              { state: "installing", message: "Rebuilding a clean runtime…" },
            ]),
          ),
        );
        ensureWorker().worker.postMessage({
          type: "sync-packages",
          packages: remaining,
        });
      } else {
        setPackageStatuses({});
      }
      appendOutput(
        remaining.length
          ? `Removed ${packageName}; rebuilding the runtime with the remaining packages.`
          : `Removed ${packageName}; the Python runtime is now clean.`,
        "system",
      );
      return;
    }

    appendOutput(`Removed ${packageName} from the workspace.`, "system");
  };

  const addCLibrary = (libraryId: string) => {
    setCLibraries((current) =>
      current.includes(libraryId) ? current : [...current, libraryId],
    );
  };

  const removeCLibrary = (libraryId: string) => {
    setCLibraries((current) => current.filter((item) => item !== libraryId));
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

    if (commandName === "make") {
      const requested = args[0] ?? workspace.activeFile.replace(/\.[^.]+$/, "");
      const activeLanguage = languageForFile(workspace.activeFile);
      const targetFile = requested.includes(".") ? requested : `${requested}${activeLanguage === "cpp" ? ".cpp" : activeLanguage === "csharp" ? ".cs" : ".c"}`;
      if (workspace.files[targetFile] === undefined) {
        appendOutput(`No such native source file: ${targetFile}`, "stderr");
        return;
      }
      void executeNative(workspace.files[targetFile], targetFile, true, "terminal");
      return;
    }
    if (commandName === "run" || commandName === "python") {
      if (
        commandName === "python" &&
        ["--version", "-V", "-v"].includes(args[0])
      ) {
        appendOutput("Python 3.12 · Pyodide WebAssembly", "stdout");
        return;
      }
      const targetFile = args[0] ?? workspace.activeFile;
      if (!targetFile || workspace.files[targetFile] === undefined) {
        appendOutput(
          targetFile
            ? `No such source file: ${targetFile}`
            : "No file is open. Select a source file first.",
          "stderr",
        );
        return;
      }
      if (runState === "loading" || runState === "running" || packageBusy) {
        appendOutput(
          "Wait for the current run or package installation to finish.",
          "stderr",
        );
        return;
      }
      runCode("terminal", targetFile);
      return;
    }

    if (commandName === "ls" || commandName === "dir") {
      appendFileList(fileNames);
      return;
    }
    if (commandName === "pwd") {
      appendOutput(workspacePath, "stdout");
      return;
    }
    if (commandName === "cat") {
      const fileName = args[0];
      if (fileName && workspace.files[fileName] !== undefined)
        appendOutput(workspace.files[fileName], "stdout");
      else
        appendOutput(
          `Usage: cat <file.py>  ·  File not found: ${fileName ?? "(missing filename)"}`,
          "stderr",
        );
      return;
    }
    if (commandName === "echo") {
      appendOutput(args.join(" "), "stdout");
      return;
    }
    if (commandName === "pip" && args[0]?.toLowerCase() === "list") {
      appendOutput(
        packages.length
          ? packages.join("\n")
          : "No packages added to this workspace yet.",
        "stdout",
      );
      return;
    }
    if (
      (commandName === "pip" && args[0]?.toLowerCase() === "install") ||
      commandName === "install"
    ) {
      const packageName = (commandName === "pip" ? args.slice(1) : args)
        .join(" ")
        .trim();
      if (!packageName) {
        appendOutput(
          "Usage: pip install <package>  ·  e.g. pip install numpy",
          "stderr",
        );
        return;
      }
      if (packageBusy || runState === "loading" || runState === "running") {
        appendOutput(
          "Wait for the current run or package installation to finish.",
          "stderr",
        );
        return;
      }
      if (
        packages.some(
          (item) => packageIdentity(item) === packageIdentity(packageName),
        ) &&
        !packages.some((item) => item === packageName && packageStatuses[item]?.state === "error")
      ) {
        appendOutput(`${packageName} is already in this workspace.`, "system");
        return;
      }
      appendOutput(
        `Installing ${packageName} into the browser runtime…`,
        "system",
      );
      installPackage(packageName);
      return;
    }
    if (commandName === "pip" && args[0]?.toLowerCase() === "uninstall") {
      const packageName = args.slice(1).join(" ");
      const configuredPackage = packages.find(
        (item) => packageIdentity(item) === packageIdentity(packageName),
      );
      if (!packageName || !configuredPackage) {
        appendOutput(
          `Package not found in this workspace: ${packageName ?? "(missing name)"}`,
          "stderr",
        );
        return;
      }
      removePackage(configuredPackage);
      return;
    }
    if (commandName === "help") {
      appendOutput(
        "DevLab uses browser-backed Python and C runtimes, not a full OS shell. input() values are collected in the Terminal before execution. Commands: run [file.py|file.c] · make [name] · python [file.py] · pip install <package> · pip uninstall <package> · pip list · ls · pwd · cat <file> · echo <text> · clear · help",
        "stdout",
      );
      return;
    }
    appendOutput(
      `Command not found: ${parts[0]}. Type help to see commands available in this browser terminal.`,
      "stderr",
    );
  };

  useEffect(() => {
    if (!window.devlabRuntime?.isDesktop) return;
    let active = true;
    void window.devlabRuntime.getStatus().then((status) => {
      if (active) setLocalRuntimeStatus(status);
    }).catch(() => {
      if (active) setLocalRuntimeStatus(null);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleShortcuts = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setCommandPaletteOpen(true);
        setCommandPaletteQuery("");
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".command-palette-input")?.focus());
        return;
      }
      if (modifier && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setCommandPaletteOpen(true);
        setCommandPaletteQuery("");
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".command-palette-input")?.focus());
        return;
      }
      if (modifier && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".search-input")?.focus());
        return;
      }
      if (modifier && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setSidebarOpen((open) => !open);
      }
      if (modifier && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setTerminalVisible((visible) => !visible);
      }
      if (modifier && event.key.toLowerCase() === "w" && openFiles.length) {
        event.preventDefault();
        closeFileTab(workspace.activeFile);
      }
      if (modifier && event.key === "Tab" && openFiles.length) {
        event.preventDefault();
        const current = openFiles.indexOf(workspace.activeFile);
        selectFile(openFiles[(current + 1) % openFiles.length]);
      }
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
          setSaveLabel("Saved in this browser");
        } catch {
          setSaveLabel("Storage unavailable");
        }
      }
      if (modifier && event.key.toLowerCase() === "f") {
        event.preventDefault();
        const inTerminal =
          event.target instanceof HTMLElement &&
          event.target.closest(".terminal-panel") !== null;
        if (inTerminal) {
          setTerminalFindOpen(true);
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>(".terminal-find-input")?.focus(),
          );
        } else {
          setSearchOpen(true);
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>(".search-input")?.focus(),
          );
        }
      }
      if (
        modifier &&
        event.key.toLowerCase() === "l" &&
        event.target instanceof HTMLElement &&
        event.target.closest(".terminal-panel")
      ) {
        event.preventDefault();
        setConsoleLines([]);
      }
      if (modifier && event.key.toLowerCase() === "h") {
        event.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>(".replace-input")?.focus(),
        );
      }
      if (
        modifier &&
        event.key === "ArrowLeft" &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest(".package-modal")
        )
      ) {
        event.preventDefault();
        if (runState === "loading" || runState === "running") stopRun();
        else runCode();
      }
      if (modifier && event.code === "Backquote") {
        event.preventDefault();
        setTerminalVisible((visible) => !visible);
      }
      if (event.key === "Escape" && commandPaletteOpen) {
        setCommandPaletteOpen(false);
        setCommandPaletteQuery("");
      }
      if (event.key === "Escape" && packageManagerOpen)
        setPackageManagerOpen(false);
      if (event.key === "Escape" && searchOpen) setSearchOpen(false);
      if (event.key === "Escape" && terminalFindOpen) {
        setTerminalFindOpen(false);
        setTerminalFindQuery("");
      }
      if (event.key === "Escape" && terminalMenuOpen)
        setTerminalMenuOpen(false);
    };
    window.addEventListener("keydown", handleShortcuts);
    return () => window.removeEventListener("keydown", handleShortcuts);
  }, [commandPaletteOpen, openFiles, packageManagerOpen, runCode, runState, searchOpen, stopRun, terminalFindOpen, terminalMenuOpen, workspace]);

  const handleClear = () => setConsoleLines([]);
  const copyTerminalOutput = async () => {
    const output = consoleLines
      .map((line) => (line.kind === "command" ? `❯ ${line.text}` : line.text))
      .join("\n");
    try {
      await navigator.clipboard.writeText(output);
      setTerminalNotice("Copied output");
      window.setTimeout(() => setTerminalNotice(""), 1400);
    } catch {
      setTerminalNotice("Clipboard unavailable");
      window.setTimeout(() => setTerminalNotice(""), 1800);
    }
  };
  const hasProblems = consoleLines.some((line) => line.kind === "stderr");
  const activeThemeLabel =
    themes.find((item) => item.id === theme)?.label ?? "Dark";
  const isRunning =
    runState === "loading" ||
    runState === "running" ||
    runState === "waiting-input";
  const errorSummary = errorLine
    ? `Runtime error on line ${errorLine}`
    : "Compiler and runtime details are shown in Terminal.";
  const commandItems = [
    { id: "run", label: "Run active file", shortcut: "Ctrl+Enter", action: () => runCode() },
    { id: "new", label: "Create new file", shortcut: "", action: createFile },
    { id: "open", label: "Open source files", shortcut: "", action: () => uploadInputRef.current?.click() },
    { id: "theme", label: "Toggle theme", shortcut: "", action: () => setTheme((current) => current === "dark" ? "light" : "dark") },
    { id: "terminal", label: "Toggle Terminal", shortcut: "Ctrl+J", action: () => setTerminalVisible((visible) => !visible) },
    { id: "search", label: "Find in file", shortcut: "Ctrl+F", action: () => setSearchOpen(true) },
    { id: "replace", label: "Find and replace", shortcut: "Ctrl+H", action: () => setSearchOpen(true) },
    { id: "explorer", label: "Toggle Explorer", shortcut: "Ctrl+B", action: () => setSidebarOpen((open) => !open) },
    { id: "zip", label: "Download project ZIP", shortcut: "", action: downloadProject },
  ];
  const filteredCommandItems = commandItems.filter((item) =>
    item.label.toLocaleLowerCase().includes(commandPaletteQuery.trim().toLocaleLowerCase()),
  );

  return (
    <div className="ide-shell" data-theme={theme}>
      <header className="topbar">
        <button
          className="brand"
          onClick={() => setSidebarOpen((open) => !open)}
          aria-label="Toggle Explorer"
        >
          <span className="brand-mark">
            <span className="brand-logo" aria-hidden="true">&lt;/&gt;</span>
          </span>
          <span className="brand-copy">
            <span className="brand-name">DevLab</span>
            <span className="brand-tagline">Cloud IDE</span>
          </span>
        </button>
        <div className="topbar-divider" />
        <div
          className="project-crumb"
          title="Double-click to rename project"
          onDoubleClick={renameProject}
        >
          <FolderOpen size={15} />
          <span>{projectName}</span>
          <ChevronDown size={13} />
        </div>
        <div className="topbar-spacer" />
        <div className="save-indicator">
          <span className="save-dot" />
          {saveLabel}
        </div>
        <button
          className="top-icon-button"
          title="Download project ZIP"
          onClick={downloadProject}
        >
          <Download size={16} />
          <span className="top-action-label">ZIP</span>
        </button>
        <button
          className="top-icon-button"
          title="Open Python, C, C++ or C# files"
          onClick={() => uploadInputRef.current?.click()}
        >
          <FolderOpen size={16} />
          <span className="top-action-label">Open</span>
        </button>
        <input
          ref={uploadInputRef}
          type="file"
          accept=".py,.c,.cpp,.cs,text/x-python,text/x-c,text/x-c++,text/x-csharp"
          multiple
          onChange={handleSourceFilesOpen}
          hidden
        />
        <label className="theme-picker" title={`Theme: ${activeThemeLabel}`}>
          <Palette size={15} />
          <select
            aria-label="Choose theme"
            value={theme}
            onChange={(event) => setTheme(event.target.value as ThemeKey)}
          >
            {themes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="ide-body">
        <div className="activity-bar" aria-label="Workspace navigation">
          <button
            className={`activity-button ${sidebarOpen ? "active" : ""}`}
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={`${sidebarOpen ? "Hide" : "Show"} Explorer`}
            aria-pressed={sidebarOpen}
            title="Explorer"
          >
            <FolderOpen size={19} />
          </button>
        </div>
        <aside
          className={`explorer ${sidebarOpen ? "explorer-open" : "explorer-closed"}`}
        >
          <div className="explorer-heading">
            <span>Explorer</span>
            <button
              className="subtle-icon"
              onClick={createFile}
              title="New Python, C, C++ or C# file"
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="project-heading">
            <button
              className="project-heading-toggle"
              onClick={() => setProjectExpanded((expanded) => !expanded)}
              aria-expanded={projectExpanded}
            >
              <ChevronDown
                size={13}
                className={
                  projectExpanded
                    ? "project-chevron-open"
                    : "project-chevron-closed"
                }
              />
              <span>{projectName.toUpperCase()}</span>
            </button>
            <button
              className="project-rename"
              onClick={renameProject}
              aria-label="Rename project folder"
              title="Rename project folder"
            >
              <Pencil size={12} />
            </button>
          </div>
          {projectExpanded && workspaceFilesVisible && (
            <div className="file-list">
              {fileNames.map((name) => (
                <div
                  key={name}
                  className={`file-row ${workspace.activeFile === name ? "file-row-active" : ""}`}
                >
                  <button
                    className="file-open"
                    onClick={() => selectFile(name)}
                    onDoubleClick={() => renameFile(name)}
                    title={`${name} · double-click to rename`}
                  >
                    <LanguageFileIcon name={name} />
                    <span>{name}</span>
                    {workspace.activeFile === name && (
                      <span className="file-active-dot" />
                    )}
                  </button>
                  <button
                    className="file-rename"
                    onClick={() => renameFile(name)}
                    aria-label={`Rename ${name}`}
                    title={`Rename ${name}`}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    className="file-delete"
                    onClick={() => deleteFile(name)}
                    aria-label={`Delete ${name}`}
                    title={`Delete ${name}`}
                    disabled={fileNames.length <= 1}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <button className="add-file-row" onClick={createFile}>
                <Plus size={14} />
                <span>New file</span>
              </button>
            </div>
          )}
          <div className="explorer-bottom">
            <div className="starter-caption">
              <button
                className="workspace-files-toggle"
                onClick={() => setWorkspaceFilesVisible((visible) => !visible)}
                aria-expanded={workspaceFilesVisible}
                title={`${workspaceFilesVisible ? "Hide" : "Show"} workspace files`}
              >
                <span>WORKSPACE FILES</span>
                <span className="starter-count">{fileNames.length}</span>
                <ChevronDown
                  size={13}
                  className={
                    workspaceFilesVisible
                      ? "project-chevron-open"
                      : "project-chevron-closed"
                  }
                />
              </button>
            </div>
            {workspaceFilesVisible && (
              <>
                <div className="starter-note">
                  Files auto-save in this browser. Add, edit, download, or
                  remove them as you work.
                </div>
                <button
                  className="package-shortcut-card"
                  onClick={() => setPackageManagerOpen(true)}
                >
                  <span className="runtime-card-icon">
                    <Package size={15} />
                  </span>
                  <span className="runtime-copy">
                    <strong>Libraries &amp; packages</strong>
                    <span>
                      {packages.length + cLibraries.length
                        ? `${packages.length} Python · ${cLibraries.length} C selected`
                        : "Manage Python, C, C++ and C# profiles"}
                    </span>
                  </span>
                  <ChevronDown size={13} />
                </button>
                <div className="runtime-card">
                  <div className="runtime-card-icon">
                    <Zap size={15} />
                  </div>
                  <div className="runtime-copy">
                    <strong>Python + C/C++/C# runtimes</strong>
                    <span>
                      {localRuntimeStatus
                        ? `Offline tools · ${Object.values(localRuntimeStatus.tools).filter((tool) => tool.available).length}/4 detected`
                        : runtimeReady
                          ? "Python 3.12 ready · C/C++/C# compilers on demand"
                          : "Online runtime · local tools checked in Desktop"}
                    </span>
                  </div>
                  <span
                    className={`runtime-status ${runtimeReady || localRuntimeStatus ? "runtime-status-ready" : ""}`}
                  />
                </div>
                {Object.keys(compiledArtifacts).length > 0 && (
                  <div className="runtime-card">
                    <div className="runtime-card-icon">
                      <Check size={15} />
                    </div>
                    <div className="runtime-copy">
                      <strong>Compiled files</strong>
                      <span>{Object.keys(compiledArtifacts).join(", ")}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        <main className="workspace-main">
          <div
            className="editor-tabs-row"
            role="tablist"
            aria-label="Open source files"
          >
            {openFiles.map((name) => (
              <div
                className={`editor-tab ${workspace.activeFile === name ? "editor-tab-active" : ""}`}
                key={name}
              >
                <button
                  className="editor-tab-select"
                  role="tab"
                  aria-selected={workspace.activeFile === name}
                  onClick={() => selectFile(name)}
                >
                  <LanguageFileIcon name={name} />
                  <span>{name}</span>
                </button>
                <button
                  className="editor-tab-close"
                  onClick={() => closeFileTab(name)}
                  aria-label={`Close ${name}`}
                  title={`Close ${name}`}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {!openFiles.length && (
              <span className="editor-tabs-empty">No open files</span>
            )}
            <button className="subtle-icon editor-new-file" onClick={createFile} title="New file" aria-label="New file">
              <Plus size={15} />
            </button>
            <div className="compiler-toolbar-actions">
              <button className="compiler-tool-button" onClick={() => uploadInputRef.current?.click()} title="Open source file" aria-label="Open source file">
                <FolderOpen size={15} />
              </button>
              <button className="compiler-tool-button" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} aria-label="Toggle editor theme">
                <Palette size={15} />
              </button>
              <button className="compiler-tool-button" onClick={() => setPackageManagerOpen(true)} title="Packages" aria-label="Manage packages">
                <Package size={15} />
              </button>
              <button className="compiler-tool-button" onClick={downloadProject} title="Download project" aria-label="Download project">
                <Download size={15} />
              </button>
              <button className="compiler-tool-button" onClick={() => setTerminalVisible((visible) => !visible)} title={`${terminalVisible ? "Hide" : "Show"} output`} aria-label={`${terminalVisible ? "Hide" : "Show"} output`}>
                <TerminalSquare size={15} />
              </button>
              <button className="compiler-tool-button compiler-run-button" onClick={() => isRunning ? stopRun() : runCode()}>
                {isRunning ? <Square size={14} /> : <Play size={14} fill="currentColor" />}
                {isRunning ? "Stop" : "Run"}
              </button>
            </div>
          </div>

          <div className="compiler-split" style={{ "--output-width": `${outputPanelWidth}%` } as CSSProperties}>
          <section className="editor-region" aria-label="Python code editor">
            {searchOpen && (
              <div className="search-panel">
                <div className="search-row">
                  <Search size={15} />
                  <input
                    className="search-input"
                    value={searchQuery}
                    onChange={(event) => {
                      setSearchQuery(event.target.value);
                      setSearchIndex(0);
                    }}
                    placeholder="Find in file"
                    autoComplete="off"
                  />
                  <span className="search-count">
                    {searchQuery
                      ? `${searchMatches.length ? searchIndex + 1 : 0}/${searchMatches.length}`
                      : ""}
                  </span>
                  <button
                    onClick={() => findNext(-1)}
                    disabled={!searchMatches.length}
                    title="Previous match"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => findNext()}
                    disabled={!searchMatches.length}
                    title="Next match"
                  >
                    ↓
                  </button>
                </div>
                <div className="search-row replace-row">
                  <span className="replace-glyph">↳</span>
                  <input
                    className="replace-input"
                    value={replaceQuery}
                    onChange={(event) => setReplaceQuery(event.target.value)}
                    placeholder="Replace with"
                    autoComplete="off"
                  />
                  <button
                    onClick={replaceCurrent}
                    disabled={!searchMatches.length}
                  >
                    Replace
                  </button>
                  <button onClick={replaceAll} disabled={!searchMatches.length}>
                    All
                  </button>
                  <button
                    onClick={() => setSearchOpen(false)}
                    title="Close search"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}
            {workspace.activeFile &&
            workspace.files[workspace.activeFile] !== undefined ? (
              <CodeEditor
                value={activeCode}
                onChange={updateCode}
                onRun={runCode}
                onCursorChange={(line, column) =>
                  setCursorPosition({ line, column })
                }
                fileName={workspace.activeFile}
              />
            ) : (
              <div className="editor-no-file">
                No file open. Choose one in Explorer or create a source file.
              </div>
            )}
            {workspace.activeFile && (
              <div className="editor-hint">
                <span className="hint-key">Ctrl</span>
                <span className="hint-key">←</span>
                <span>to run</span>
                <span className="hint-separator">·</span>
                <span>Ctrl+S saves</span>
              </div>
            )}
          </section>

          {terminalVisible && (
            <section
              className="terminal-panel"
              aria-label="Output"
            >
              <div
                className="terminal-resize-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize output panel"
                aria-valuemin={30}
                aria-valuemax={70}
                aria-valuenow={outputPanelWidth}
                tabIndex={0}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  const containerWidth = event.currentTarget.closest(".compiler-split")?.clientWidth ?? 1;
                  const containerHeight = event.currentTarget.closest(".compiler-split")?.clientHeight ?? 1;
                  terminalResizeStart.current = {
                    x: event.clientX,
                    y: event.clientY,
                    width: outputPanelWidth,
                    containerWidth,
                    containerHeight,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const start = terminalResizeStart.current;
                  if (!start) return;
                  const stacked = window.matchMedia("(max-width: 760px)").matches;
                  const delta = stacked
                    ? ((start.y - event.clientY) / start.containerHeight) * 100
                    : ((start.x - event.clientX) / start.containerWidth) * 100;
                  setOutputPanelWidth(Math.min(70, Math.max(30, start.width + delta)));
                }}
                onPointerUp={(event) => {
                  terminalResizeStart.current = null;
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    event.currentTarget.releasePointerCapture(event.pointerId);
                }}
                onKeyDown={(event) => {
                  const stacked = window.matchMedia("(max-width: 760px)").matches;
                  const previous = stacked ? "ArrowUp" : "ArrowLeft";
                  const next = stacked ? "ArrowDown" : "ArrowRight";
                  if (event.key !== previous && event.key !== next) return;
                  event.preventDefault();
                  setOutputPanelWidth((width) => Math.min(70, Math.max(30, width + (event.key === previous ? 2 : -2))));
                }}
              />
              <div className="terminal-topbar">
                <div className="terminal-window-controls" aria-hidden="true">
                  <span className="terminal-window-light terminal-window-close" />
                  <span className="terminal-window-light terminal-window-minimize" />
                  <span className="terminal-window-light terminal-window-expand" />
                </div>
                <div className="terminal-window-title" aria-hidden="true">
                  {projectName.trim() || "DevLab"} — terminal
                </div>
                <div className="terminal-tabs">
                  <button
                    className={`terminal-tab ${activePanel === "problems" ? "terminal-tab-active" : ""}`}
                    onClick={() => {
                      setActivePanel("problems");
                      setTerminalMenuOpen(false);
                    }}
                  >
                    Problems
                    {hasProblems && <span className="problem-count">1</span>}
                  </button>
                  <button
                    className={`terminal-tab ${activePanel === "output" ? "terminal-tab-active" : ""}`}
                    onClick={() => {
                      setActivePanel("output");
                      setTerminalMenuOpen(false);
                    }}
                  >
                    Output
                  </button>
                  <button
                    className={`terminal-tab ${activePanel === "terminal" ? "terminal-tab-active" : ""}`}
                    onClick={() => {
                      setActivePanel("terminal");
                      setTerminalMenuOpen(false);
                    }}
                  >
                    Terminal
                  </button>
                </div>
                <div className="terminal-actions">
                  <span
                    className="terminal-runtime-label"
                    title={languageForFile(workspace.activeFile) === "python" ? "Python 3.12 running in WebAssembly" : `${NATIVE_PROFILES[languageForFile(workspace.activeFile) as NativeLanguage]?.label ?? "Native"} · Wandbox`}
                  >
                    <TerminalSquare size={14} />
                    {languageForFile(workspace.activeFile) === "python" ? "Python" : NATIVE_PROFILES[languageForFile(workspace.activeFile) as NativeLanguage]?.label ?? "Native"}
                  </span>
                  <button
                    className="subtle-icon"
                    onClick={() => {
                      setTerminalMenuOpen(false);
                      handleClear();
                    }}
                    title="Clear output"
                    aria-label="Clear output"
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    className="subtle-icon"
                    onClick={() => setTerminalMenuOpen((open) => !open)}
                    title="More terminal actions"
                    aria-label="More terminal actions"
                    aria-expanded={terminalMenuOpen}
                  >
                    <Ellipsis size={16} />
                  </button>
                  {terminalMenuOpen && (
                    <div className="terminal-actions-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTerminalMenuOpen(false);
                          setTerminalFindOpen(true);
                          requestAnimationFrame(() =>
                            document.querySelector<HTMLInputElement>(".terminal-find-input")?.focus(),
                          );
                        }}
                      >
                        <Search size={14} />
                        <span>Find in Terminal</span>
                        <kbd>Ctrl+F</kbd>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTerminalMenuOpen(false);
                          void copyTerminalOutput();
                        }}
                        disabled={!consoleLines.length}
                      >
                        <Copy size={14} />
                        <span>{terminalNotice || "Copy all output"}</span>
                      </button>
                    </div>
                  )}
                  <button
                    className="subtle-icon"
                    onClick={() => setOutputPanelWidth(terminalMaximized ? 50 : 70)}
                    title={terminalMaximized ? "Restore panel" : "Maximize panel"}
                    aria-label={terminalMaximized ? "Restore terminal panel" : "Maximize terminal panel"}
                  >
                    {terminalMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                  <button
                    className="subtle-icon"
                    onClick={() => setTerminalVisible(false)}
                    title="Hide terminal · Ctrl+~"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              {terminalFindOpen && activePanel !== "problems" && (
                <div className="terminal-find-row">
                  <Search size={13} aria-hidden="true" />
                  <input
                    className="terminal-find-input"
                    value={terminalFindQuery}
                    onChange={(event) => setTerminalFindQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setTerminalFindOpen(false);
                        setTerminalFindQuery("");
                      }
                    }}
                    aria-label="Find in terminal output"
                    placeholder="Find in output"
                    autoComplete="off"
                  />
                  <span className="terminal-find-count">
                    {terminalFindQuery.trim()
                      ? `${displayedConsoleLines.length} line${displayedConsoleLines.length === 1 ? "" : "s"}`
                      : "Filter output"}
                  </span>
                  <button
                    className="terminal-find-close"
                    onClick={() => {
                      setTerminalFindOpen(false);
                      setTerminalFindQuery("");
                    }}
                    aria-label="Close terminal search"
                    title="Close search"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
              <div className="terminal-content" ref={outputRef}>
                {activePanel === "problems" ? (
                  hasProblems ? (
                    <div className="problem-empty">
                      <AlertCircle size={15} />
                      {errorSummary}
                    </div>
                  ) : (
                    <div className="problem-empty">
                      <Check size={15} />
                      No problems detected
                    </div>
                  )
                ) : (
                  <>
                    {displayedConsoleLines.length ? (
                      <div className="output-lines">
                        {displayedConsoleLines.map((line) => (
                          <div
                            key={line.id}
                            className={`output-line output-${line.kind}`}
                          >
                            {line.kind === "files" ? (
                              <div className="output-file-grid" aria-label="Workspace files">
                                {line.files?.map((name) => {
                                  const icon = getNerdFileIcon(name);
                                  return (
                                    <span
                                      key={name}
                                      className={`output-file-item output-file-${icon.kind}`}
                                    >
                                      <NerdIcon glyph={icon.glyph} className="output-file-icon" />
                                      <span>{name}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <>
                                {line.kind === "command" && (
                                  <span className="prompt-chevron">›</span>
                                )}
                                {line.text}
                              </>
                            )}
                          </div>
                        ))}
                        {runState === "loading" && (
                          <div className="output-line output-system">
                            <span className="terminal-spinner" />
                            Preparing Python and workspace packages…
                          </div>
                        )}
                        {runState === "running" && (
                          <div className="output-line output-system">
                            <span className="terminal-spinner" />
                            Running your program…
                          </div>
                        )}
                      </div>
                    ) : terminalFindOpen && terminalFindQuery.trim() ? (
                      <div className="terminal-no-match">No matching output lines</div>
                    ) : null}
                    {activePanel === "terminal" && (
                      <div className="terminal-session-line" aria-label="Terminal session">
                        <span className="terminal-session-path">
                          {workspacePath.replace(/^\/workspace/, "~")}
                        </span>
                        <span className="terminal-session-muted">via</span>
                        <span className="terminal-session-python">
                          <NerdIcon glyph={languageForFile(workspace.activeFile) === "python" ? NERD_GLYPHS.python : languageForFile(workspace.activeFile) === "c" ? NERD_GLYPHS.c : languageForFile(workspace.activeFile) === "cpp" ? NERD_GLYPHS.cpp : NERD_GLYPHS.csharp} />
                          {languageForFile(workspace.activeFile) === "python" ? "Python 3.12" : `${NATIVE_PROFILES[languageForFile(workspace.activeFile) as NativeLanguage]?.label ?? "Native"} · Wandbox`}
                        </span>
                        <span className="terminal-session-muted">via</span>
                        <span className="terminal-session-runtime">
                          <NerdIcon glyph={NERD_GLYPHS.cloud} /> browser runtime
                        </span>
                      </div>
                    )}
                    {activePanel === "terminal" && (pendingInputPrompts ? (
                      <div className="terminal-input-row">
                        <span className="terminal-input-label">
                          {pendingInputPrompts[pendingInputIndex] ?? "Input"}
                        </span>
                        <input
                          value={pendingInputValue}
                          onChange={(event) =>
                            setPendingInputValue(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              submitPythonInput();
                            }
                          }}
                          aria-label="Python input"
                          placeholder=""
                          autoFocus
                          autoComplete="off"
                        />
                      </div>
                    ) : (
                      <div className="terminal-command-row">
                        <span className="terminal-command-prompt" aria-hidden="true">❯</span>
                        <input
                          value={commandInput}
                          onChange={(event) => setCommandInput(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              submitTerminalCommand(commandInput);
                            }
                            if (event.key === "ArrowUp" && commandHistory.length) {
                              event.preventDefault();
                              const next = Math.max(
                                0,
                                historyIndex < 0
                                  ? commandHistory.length - 1
                                  : historyIndex - 1,
                              );
                              setHistoryIndex(next);
                              setCommandInput(commandHistory[next]);
                            }
                            if (event.key === "ArrowDown" && historyIndex >= 0) {
                              event.preventDefault();
                              const next = historyIndex + 1;
                              if (next >= commandHistory.length) {
                                setHistoryIndex(-1);
                                setCommandInput("");
                              } else {
                                setHistoryIndex(next);
                                setCommandInput(commandHistory[next]);
                              }
                            }
                          }}
                          aria-label="Terminal command"
                          placeholder=""
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                        />
                      </div>
                    ))}
                  </>
                )}
              </div>
              <div className="terminal-status">
                <span className="terminal-status-dot" />
                {runState === "loading"
                  ? "Preparing runtime"
                  : runState === "running"
                    ? "Executing"
                    : runState === "waiting-input"
                      ? "Waiting for input"
                      : runState === "error"
                        ? "Finished with errors"
                        : runState === "done"
                          ? "Process finished"
                          : packageBusy
                            ? "Installing package"
                            : "Terminal ready"}
                <span className="terminal-status-spacer" />
                <Clock3 size={12} />
                <span>
                  {languageForFile(workspace.activeFile) !== "python" && languageForFile(workspace.activeFile) !== "unknown"
                    ? `${NATIVE_PROFILES[languageForFile(workspace.activeFile) as NativeLanguage]?.label ?? "Native"} · Wandbox`
                    : runtimeReady
                      ? "Python 3.12 · WebAssembly"
                      : "Python 3.12 · first run downloads runtime"}
                </span>
              </div>
            </section>
          )}
          </div>

          <footer className="statusbar">
            <div className="status-left">
              <span className="status-branch">
                <Code2 size={13} />
                main
              </span>
              <span>
                <Circle size={10} />
                {fileNames.length}
              </span>
              <span>
                <AlertCircle size={12} />
                {hasProblems ? "1" : "0"}
              </span>
            </div>
            <div className="status-right">
              <span>
                Ln {cursorPosition.line}, Col {cursorPosition.column}
              </span>
              <span>Spaces: 4</span>
              <span>UTF-8</span>
              <span>
                {languageForFile(workspace.activeFile) === "python" ? "Python 3" : NATIVE_PROFILES[languageForFile(workspace.activeFile) as NativeLanguage]?.displayStandard ?? "Source"}
              </span>
              <button
                className="status-terminal-toggle"
                onClick={() => setTerminalVisible((visible) => !visible)}
              >
                <TerminalSquare size={12} />
                {terminalVisible ? "Hide terminal" : "Show terminal"} · Ctrl+~
              </button>
              <span className="status-cloud">
                <span className="taskbar-code-icon" aria-label="Code icon">&lt;/&gt;</span>
                DevLab runtime
              </span>
            </div>
          </footer>
        </main>
      </div>

      {commandPaletteOpen && (
        <div
          className="modal-backdrop command-palette-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCommandPaletteOpen(false);
          }}
        >
          <div className="package-modal command-palette-modal" role="dialog" aria-modal="true" aria-label="Command Palette">
            <div className="modal-header">
              <div className="modal-heading-icon"><Zap size={16} /></div>
              <div>
                <h2>Command Palette</h2>
                <p>Search and run DevLab commands</p>
              </div>
              <button className="modal-close" onClick={() => setCommandPaletteOpen(false)} aria-label="Close Command Palette"><X size={15} /></button>
            </div>
            <div className="command-palette-search">
              <Search size={15} />
              <input
                className="command-palette-input"
                value={commandPaletteQuery}
                onChange={(event) => setCommandPaletteQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setCommandPaletteOpen(false);
                  if (event.key === "Enter" && filteredCommandItems[0]) {
                    filteredCommandItems[0].action();
                    setCommandPaletteOpen(false);
                    setCommandPaletteQuery("");
                  }
                }}
                placeholder="Type a command…"
                autoComplete="off"
                autoFocus
              />
            </div>
            <div className="command-palette-list">
              {filteredCommandItems.length ? filteredCommandItems.map((item) => (
                <button
                  key={item.id}
                  className="command-palette-item"
                  onClick={() => {
                    item.action();
                    setCommandPaletteOpen(false);
                    setCommandPaletteQuery("");
                  }}
                >
                  <span>{item.label}</span>
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </button>
              )) : <div className="command-palette-empty">No matching commands</div>}
            </div>
          </div>
        </div>
      )}

      <PackageManager
        open={packageManagerOpen}
        pythonPackages={packages}
        pythonStatuses={packageStatuses}
        pythonBusy={packageBusy}
        cLibraries={cLibraries}
        onInstallPython={installPackage}
        onRemovePython={removePackage}
        onAddCLibrary={addCLibrary}
        onRemoveCLibrary={removeCLibrary}
        onClose={() => setPackageManagerOpen(false)}
      />
    </div>
  );
}
