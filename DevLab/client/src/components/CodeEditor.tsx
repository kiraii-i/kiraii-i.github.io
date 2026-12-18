import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { languageForFile } from "@/lib/nativeRuntime";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  onCursorChange: (line: number, column: number) => void;
  fileName: string;
};
type CompletionKind = "keyword" | "built-in" | "function" | "method";
type Completion = {
  label: string;
  detail: string;
  kind: CompletionKind;
  insertion: string;
};
type CompletionState = {
  items: Completion[];
  start: number;
  end: number;
  left: number;
  top: number;
};

const keywords = new Set([
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "False",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "True",
  "try",
  "while",
  "with",
  "yield",
  "None",
]);
const keywordInsert: Record<string, string> = {
  def: "def ",
  class: "class ",
  for: "for ",
  if: "if ",
  elif: "elif ",
  else: "else:",
  while: "while ",
  try: "try:",
  except: "except ",
  return: "return ",
  import: "import ",
  from: "from ",
  with: "with ",
  async: "async ",
  await: "await ",
  pass: "pass",
};
const tokenPattern =
  /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|(?:f|r|b|u)?"(?:\\.|[^"\\])*"|(?:f|r|b|u)?'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b[A-Za-z_]\w*\b|(?:\+|-|\*|\/|%|=|<|>|!|\||&|\^|~)+/g;
const pairedCharacters: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "'": "'",
  '"': '"',
};
const builtins = [
  "abs",
  "all",
  "any",
  "ascii",
  "bin",
  "bool",
  "breakpoint",
  "bytearray",
  "bytes",
  "callable",
  "chr",
  "classmethod",
  "compile",
  "complex",
  "dict",
  "dir",
  "divmod",
  "enumerate",
  "eval",
  "filter",
  "float",
  "format",
  "frozenset",
  "getattr",
  "hasattr",
  "hash",
  "help",
  "hex",
  "id",
  "input",
  "int",
  "isinstance",
  "issubclass",
  "iter",
  "len",
  "list",
  "map",
  "max",
  "memoryview",
  "min",
  "next",
  "object",
  "oct",
  "open",
  "ord",
  "pow",
  "print",
  "property",
  "range",
  "repr",
  "reversed",
  "round",
  "set",
  "setattr",
  "slice",
  "sorted",
  "staticmethod",
  "str",
  "sum",
  "super",
  "tuple",
  "type",
  "vars",
  "zip",
];
const commonMethods = [
  "append",
  "capitalize",
  "clear",
  "copy",
  "count",
  "extend",
  "find",
  "format",
  "get",
  "index",
  "insert",
  "items",
  "join",
  "keys",
  "lower",
  "pop",
  "remove",
  "replace",
  "reverse",
  "setdefault",
  "sort",
  "split",
  "strip",
  "title",
  "update",
  "upper",
  "values",
];
const cppKeywords = new Set([
  "alignas", "alignof", "asm", "bool", "catch", "class", "constexpr", "const_cast", "delete", "dynamic_cast", "explicit", "export", "false", "friend", "namespace", "new", "noexcept", "nullptr", "operator", "override", "private", "protected", "public", "reinterpret_cast", "static_cast", "template", "this", "throw", "true", "try", "typename", "using", "virtual", "wchar_t",
]);
const csharpKeywords = new Set([
  "abstract", "as", "base", "bool", "break", "byte", "case", "catch", "char", "class", "const", "continue", "decimal", "default", "delegate", "do", "double", "else", "enum", "event", "explicit", "false", "finally", "fixed", "float", "for", "foreach", "if", "implicit", "in", "int", "interface", "internal", "is", "lock", "long", "namespace", "new", "null", "object", "operator", "out", "override", "params", "private", "protected", "public", "readonly", "ref", "return", "sealed", " short", "sizeof", "stackalloc", "static", "string", "struct", "switch", "this", "throw", "true", "try", "typeof", "uint", "ulong", "unchecked", "unsafe", "ushort", "using", "virtual", "void", "volatile", "while", "var", "async", "await",
]);
const cKeywords = new Set([
  "auto",
  "break",
  "case",
  "char",
  "const",
  "continue",
  "default",
  "do",
  "double",
  "else",
  "enum",
  "extern",
  "float",
  "for",
  "goto",
  "if",
  "int",
  "long",
  "register",
  "return",
  "short",
  "signed",
  "sizeof",
  "static",
  "struct",
  "switch",
  "typedef",
  "union",
  "unsigned",
  "void",
  "volatile",
  "while",
  "NULL",
  "true",
  "false",
]);
const cppBuiltins = ["std", "cout", "cin", "cerr", "endl", "vector", "string", "map", "set", "sort", "max", "min", "size", "make_pair"];
const csharpBuiltins = ["Console", "WriteLine", "ReadLine", "Convert", "Math", "DateTime", "List", "Dictionary", "String", "ToString"];
const cBuiltins = [
  "printf",
  "scanf",
  "puts",
  "getchar",
  "putchar",
  "malloc",
  "calloc",
  "realloc",
  "free",
  "strlen",
  "strcpy",
  "strcmp",
  "memcpy",
  "assert",
];
const cTokenPattern =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|#\s*[A-Za-z_]\w*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?[fLu]*\b|\b[A-Za-z_]\w*\b|(?:\+\+|--|==|!=|<=|>=|&&|\|\||->|<<|>>|[+\-*\/%<>&|^~!?:;,.{}()[\]])/g;
const keywordDescriptions: Record<string, string> = {
  def: "define a function",
  class: "define a class",
  for: "start a for loop",
  if: "conditional block",
  elif: "additional condition",
  else: "fallback branch",
  while: "start a while loop",
  try: "exception handling",
  except: "handle an exception",
  return: "return a value",
  import: "import a module",
  from: "import from a module",
  with: "context manager",
  async: "asynchronous code",
  await: "wait for an async result",
};

function tokenClass(token: string, isCall = false) {
  if (token.startsWith("#")) return "syntax-comment";
  if (/^(?:f|r|b|u)?["']/.test(token)) return "syntax-string";
  if (/^\d/.test(token)) return "syntax-number";
  if (keywords.has(token)) return "syntax-keyword";
  if (builtins.includes(token)) return "syntax-builtin";
  if (isCall) return "syntax-function";
  if (/^[A-Za-z_]\w*$/.test(token)) return "syntax-name";
  return "syntax-operator";
}

function highlightCLine(line: string): ReactNode[] | string {
  const result: ReactNode[] = [];
  let cursor = 0;
  for (const match of line.matchAll(cTokenPattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > cursor) result.push(line.slice(cursor, start));
    const className =
      token.startsWith("//") || token.startsWith("/*")
        ? "syntax-comment"
        : token.startsWith("#")
          ? "syntax-keyword"
          : token.startsWith('"') || token.startsWith("'")
            ? "syntax-string"
            : /^\d/.test(token)
              ? "syntax-number"
              : cKeywords.has(token)
                ? "syntax-keyword"
                : cBuiltins.includes(token)
                  ? "syntax-builtin"
                  : /^[A-Za-z_]\w*$/.test(token) &&
                      /^\s*\(/.test(line.slice(start + token.length))
                    ? "syntax-function"
                    : /^[A-Za-z_]\w*$/.test(token)
                      ? "syntax-name"
                      : "syntax-operator";
    result.push(
      <span className={className} key={`${start}-${token}`}>
        {token}
      </span>,
    );
    cursor = start + token.length;
  }
  if (cursor < line.length) result.push(line.slice(cursor));
  return result.length ? result : " ";
}

function highlightLine(line: string): ReactNode[] | string {
  const result: ReactNode[] = [];
  let cursor = 0;
  for (const match of line.matchAll(tokenPattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > cursor) result.push(line.slice(cursor, start));
    const isCall =
      /^[A-Za-z_]\w*$/.test(token) &&
      /^\s*\(/.test(line.slice(start + token.length));
    result.push(
      <span className={tokenClass(token, isCall)} key={`${start}-${token}`}>
        {token}
      </span>,
    );
    cursor = start + token.length;
  }
  if (cursor < line.length) result.push(line.slice(cursor));
  return result.length ? result : " ";
}

export default function CodeEditor({
  value,
  onChange,
  onRun,
  onCursorChange,
  fileName,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const suppressCompletions = useRef(false);
  const [activeLine, setActiveLine] = useState(0);
  const [completionState, setCompletionState] =
    useState<CompletionState | null>(null);
  const [selectedCompletion, setSelectedCompletion] = useState(0);
  const lines = useMemo(() => value.split("\n"), [value]);
  const language = languageForFile(fileName);
  const isPython = language === "python";
  const isC = language === "c";
  const isCpp = language === "cpp";
  const isCSharp = language === "csharp";
  const isNative = isC || isCpp || isCSharp;

  const reportCursor = (target: HTMLTextAreaElement) => {
    const beforeCursor = target.value.slice(0, target.selectionStart);
    const cursorLines = beforeCursor.split("\n");
    setActiveLine(cursorLines.length - 1);
    onCursorChange(cursorLines.length, (cursorLines.at(-1) ?? "").length + 1);
  };

  const refreshCompletions = (target: HTMLTextAreaElement) => {
    reportCursor(target);
    if (
      suppressCompletions.current ||
      target.selectionStart !== target.selectionEnd
    ) {
      setCompletionState(null);
      return;
    }
    const beforeCursor = target.value.slice(0, target.selectionStart);
    const lineStart = beforeCursor.lastIndexOf("\n") + 1;
    const beforeLine = beforeCursor.slice(lineStart);
    const wordMatch = /[A-Za-z_]\w*$/.exec(beforeLine);
    if (!wordMatch || wordMatch[0].length < 2) {
      setCompletionState(null);
      return;
    }

    const query = wordMatch[0];
    const start = lineStart + wordMatch.index;
    const isMember = target.value[start - 1] === ".";
    const lowerQuery = query.toLowerCase();
    const candidates: Completion[] = isNative
      ? [...(isCSharp ? csharpKeywords : isCpp ? cppKeywords : cKeywords), ...(isCSharp ? csharpBuiltins : isCpp ? cppBuiltins : cBuiltins)].map((name) => ({
          label: name,
          detail: (cKeywords.has(name) || cppKeywords.has(name) || csharpKeywords.has(name))
            ? `${isCSharp ? "C#" : isCpp ? "C++" : "C"} keyword`
            : `${isCSharp ? "C#" : isCpp ? "C++" : "C"} library symbol`,
          kind: (cKeywords.has(name) || cppKeywords.has(name) || csharpKeywords.has(name))
            ? ("keyword" as const)
            : ("function" as const),
          insertion: (cBuiltins.includes(name) || cppBuiltins.includes(name) || csharpBuiltins.includes(name)) ? `${name}()` : name,
        }))
      : isMember
        ? commonMethods.map((name) => ({
            label: name,
            detail: "Python method",
            kind: "method",
            insertion: `${name}()`,
          }))
        : [
            ...[...keywords].map((name) => ({
              label: name,
              detail: keywordDescriptions[name] ?? "Python keyword",
              kind: "keyword" as const,
              insertion: keywordInsert[name] ?? name,
            })),
            ...builtins.map((name) => ({
              label: name,
              detail: "built-in function",
              kind: "built-in" as const,
              insertion: `${name}()`,
            })),
            ...Array.from(
              target.value.matchAll(/^\s*def\s+([A-Za-z_]\w*)/gm),
              (match) => match[1],
            ).map((name) => ({
              label: name,
              detail: "function in this file",
              kind: "function" as const,
              insertion: `${name}()`,
            })),
          ];
    const unique = new Map<string, Completion>();
    for (const item of candidates) {
      if (
        item.label.toLowerCase().startsWith(lowerQuery) &&
        item.label.toLowerCase() !== lowerQuery &&
        !unique.has(item.label)
      )
        unique.set(item.label, item);
    }
    const items = [...unique.values()].slice(0, 8);
    if (!items.length) {
      setCompletionState(null);
      return;
    }

    const textarea = target;
    const rect = textarea.getBoundingClientRect();
    const style = window.getComputedStyle(textarea);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (context) context.font = style.font;
    const cursorTextWidth =
      context?.measureText(beforeLine).width ?? query.length * 7.2;
    const lineIndex = beforeCursor.split("\n").length - 1;
    const lineHeight = Number.parseFloat(style.lineHeight) || 26;
    const paddingLeft = Number.parseFloat(style.paddingLeft) || 76;
    const paddingTop = Number.parseFloat(style.paddingTop) || 17;
    const left = Math.max(
      58,
      Math.min(
        rect.width - 258,
        paddingLeft + cursorTextWidth - textarea.scrollLeft,
      ),
    );
    const top = Math.max(
      8,
      Math.min(
        rect.height - 166,
        paddingTop +
          lineIndex * lineHeight -
          textarea.scrollTop +
          lineHeight +
          3,
      ),
    );
    setCompletionState({ items, start, end: target.selectionEnd, left, top });
    setSelectedCompletion(0);
  };

  const syncScroll = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (highlightRef.current)
      highlightRef.current.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
    if (gutterRef.current)
      gutterRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
    if (completionState) refreshCompletions(textarea);
  };

  const applyCompletion = (index = selectedCompletion) => {
    const target = textareaRef.current;
    if (!target || !completionState) return;
    const item = completionState.items[index];
    if (!item) return;
    const { start, end } = completionState;
    const next = `${target.value.slice(0, start)}${item.insertion}${target.value.slice(end)}`;
    suppressCompletions.current = true;
    onChange(next);
    setCompletionState(null);
    const insideCall =
      ["built-in", "function", "method"].includes(item.kind) &&
      item.insertion.endsWith("()");
    const caret = start + item.insertion.length - (insideCall ? 1 : 0);
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(caret, caret);
      reportCursor(target);
    });
  };

  const insertPairedCharacter = (
    target: HTMLTextAreaElement,
    opening: string,
  ) => {
    const closing = pairedCharacters[opening];
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const selected = target.value.slice(start, end);
    const insertion = `${opening}${selected}${closing}`;
    onChange(
      `${target.value.slice(0, start)}${insertion}${target.value.slice(end)}`,
    );
    setCompletionState(null);
    const caret = start + 1 + selected.length;
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(caret, caret);
      reportCursor(target);
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;

    if (completionState && event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedCompletion(
        (current) => (current + 1) % completionState.items.length,
      );
      return;
    }
    if (completionState && event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedCompletion(
        (current) =>
          (current - 1 + completionState.items.length) %
          completionState.items.length,
      );
      return;
    }
    if (completionState && (event.key === "Tab" || event.key === "Enter")) {
      event.preventDefault();
      applyCompletion();
      return;
    }
    if (event.key === "Escape" && completionState) {
      event.preventDefault();
      suppressCompletions.current = true;
      setCompletionState(null);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      onRun();
      return;
    }

    if (Object.hasOwn(pairedCharacters, event.key)) {
      event.preventDefault();
      insertPairedCharacter(target, event.key);
      return;
    }
    if (
      [")", "]", "}", "'", '"'].includes(event.key) &&
      target.value[start] === event.key &&
      start === end
    ) {
      event.preventDefault();
      target.setSelectionRange(start + 1, start + 1);
      reportCursor(target);
      return;
    }
    if (event.key === "Backspace" && start === end && start > 0) {
      const opener = target.value[start - 1];
      if (
        pairedCharacters[opener] &&
        target.value[start] === pairedCharacters[opener]
      ) {
        event.preventDefault();
        onChange(
          `${target.value.slice(0, start - 1)}${target.value.slice(start + 1)}`,
        );
        setCompletionState(null);
        requestAnimationFrame(() => {
          target.setSelectionRange(start - 1, start - 1);
          reportCursor(target);
        });
        return;
      }
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const next = `${target.value.slice(0, start)}    ${target.value.slice(end)}`;
      onChange(next);
      suppressCompletions.current = false;
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 4;
        reportCursor(target);
      });
      return;
    }
    if (event.key === "Enter") {
      const currentLine = target.value.slice(0, start).split("\n").at(-1) ?? "";
      const indentation = currentLine.match(/^\s*/)?.[0] ?? "";
      const extraIndent =
        isPython && /:\s*(?:#.*)?$/.test(currentLine.trimEnd()) ? "    " :
        isNative && /[{]\s*$/.test(currentLine.trimEnd()) ? "    " : "";
      if (indentation || extraIndent) {
        event.preventDefault();
        const insertion = `\n${indentation}${extraIndent}`;
        onChange(
          `${target.value.slice(0, start)}${insertion}${target.value.slice(end)}`,
        );
        setCompletionState(null);
        requestAnimationFrame(() => {
          target.setSelectionRange(
            start + insertion.length,
            start + insertion.length,
          );
          reportCursor(target);
        });
      }
    }
  };

  return (
    <div className="code-editor" onClick={() => textareaRef.current?.focus()}>
      <div className="code-gutter-clip" aria-hidden="true">
        <div className="code-gutter" ref={gutterRef}>
          {lines.map((_, index) => (
            <div
              key={index}
              className={`line-number ${activeLine === index ? "line-number-active" : ""}`}
            >
              {index + 1}
            </div>
          ))}
        </div>
      </div>
      <div className="code-text-wrap">
        <div className="code-highlight" ref={highlightRef} aria-hidden="true">
          {lines.map((line, index) => (
            <div
              key={index}
              className={`highlight-line ${activeLine === index ? "highlight-line-active" : ""}`}
            >
              {isC ? highlightCLine(line) : highlightLine(line)}
            </div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          className="code-textarea"
          value={value}
          onChange={(event) => {
            suppressCompletions.current = false;
            onChange(event.target.value);
            refreshCompletions(event.currentTarget);
          }}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
          onClick={(event) => {
            suppressCompletions.current = false;
            refreshCompletions(event.currentTarget);
          }}
          onKeyUp={(event) => refreshCompletions(event.currentTarget)}
          onSelect={(event) => refreshCompletions(event.currentTarget)}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label={`${fileName} ${isPython ? "Python" : isCSharp ? "C#" : isCpp ? "C++" : "C"} source code`}
          wrap="off"
        />
      </div>
      {completionState && (
        <div
          className="completion-popup"
          style={{ left: completionState.left, top: completionState.top }}
          role="listbox"
          aria-label={`${isPython ? "Python" : isCSharp ? "C#" : isCpp ? "C++" : "C"} completions`}
        >
          {completionState.items.map((item, index) => (
            <button
              key={`${item.kind}-${item.label}`}
              className={`completion-item ${index === selectedCompletion ? "completion-item-selected" : ""}`}
              role="option"
              aria-selected={index === selectedCompletion}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyCompletion(index)}
            >
              <span className={`completion-kind completion-kind-${item.kind}`}>
                {item.kind === "function"
                  ? "ƒ"
                  : item.kind === "keyword"
                    ? "K"
                    : item.kind === "method"
                      ? "M"
                      : "B"}
              </span>
              <span className="completion-label">{item.label}</span>
              <span className="completion-detail">{item.detail}</span>
            </button>
          ))}
          <div className="completion-footer">
            <span>↑ ↓ select</span>
            <span>Enter / Tab complete</span>
            <span>Esc close</span>
          </div>
        </div>
      )}
      {!isPython && !isNative && (
        <div className="editor-warning">
          Supported runnable files: .py, .c, .cpp, .cc, .cxx and .cs.
        </div>
      )}
    </div>
  );
}
