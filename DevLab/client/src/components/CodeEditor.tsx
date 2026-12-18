import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { useRef } from "react";
import { languageForFile } from "@/lib/nativeRuntime";

loader.config({ monaco });

type Props = {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  onCursorChange: (line: number, column: number) => void;
  fileName: string;
};

function editorLanguage(fileName: string) {
  const language = languageForFile(fileName);
  return language === "python" ? "python" : language === "cpp" ? "cpp" : language === "csharp" ? "csharp" : language === "c" ? "c" : "plaintext";
}

function configureTheme() {
  monaco.editor.defineTheme("devlab-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "A1D88A", fontStyle: "italic" },
      { token: "string", foreground: "F6B750" },
      { token: "number", foreground: "FF9F43" },
      { token: "keyword", foreground: "DA3F45" },
      { token: "type.identifier", foreground: "0A9DBB" },
      { token: "identifier", foreground: "DCDEDF" },
      { token: "delimiter", foreground: "DCDEDF" },
    ],
    colors: {
      "editor.background": "#000000",
      "editor.foreground": "#DCDEDF",
      "editorLineNumber.foreground": "#858585",
      "editorLineNumber.activeForeground": "#DCDEDF",
      "editor.lineHighlightBackground": "#111111",
      "editor.selectionBackground": "#264F78",
      "editorCursor.foreground": "#007ACC",
      "editorIndentGuide.background": "#181818",
      "editorIndentGuide.activeBackground": "#333333",
    },
  });
}

export default function CodeEditor({ value, onChange, onRun, onCursorChange, fileName }: Props) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<monaco.editor.ITextModel | null>(null);

  const handleMount: OnMount = (editor, monacoApi) => {
    editorRef.current = editor;
    modelRef.current = editor.getModel();
    configureTheme();
    monacoApi.editor.setTheme("devlab-dark");
    editor.addAction({
      id: "devlab.run-file",
      label: "DevLab: Run File",
      keybindings: [monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.Enter],
      run: onRun,
    });
    editor.onDidChangeCursorPosition(({ position }) => onCursorChange(position.lineNumber, position.column));
    editor.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyS, () => {
      editor.getAction("editor.action.formatDocument")?.run();
    });
  };

  return (
    <div className="code-editor monaco-code-editor" aria-label={`${fileName} source code`}>
      <Editor
        path={`file:///devlab/${fileName}`}
        language={editorLanguage(fileName)}
        value={value}
        theme="devlab-dark"
        onMount={handleMount}
        onChange={(next) => onChange(next ?? "")}
        options={{
          automaticLayout: true,
          minimap: { enabled: true, renderCharacters: false, maxColumn: 120 },
          folding: true,
          foldingHighlight: true,
          showFoldingControls: "always",
          multiCursorModifier: "alt",
          multiCursorPaste: "spread",
          wordWrap: "off",
          lineNumbers: "on",
          fontSize: 13,
          lineHeight: 26,
          tabSize: 4,
          insertSpaces: true,
          bracketPairColorization: { enabled: true },
          guides: { indentation: true, bracketPairs: true },
          quickSuggestions: true,
          suggestOnTriggerCharacters: true,
          renderWhitespace: "selection",
          padding: { top: 14, bottom: 72 },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
        }}
      />
    </div>
  );
}
