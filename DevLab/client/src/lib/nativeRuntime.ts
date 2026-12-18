export type NativeLanguage = "c" | "cpp" | "csharp";

export type NativeProfile = {
  language: NativeLanguage;
  label: string;
  compiler: string;
  standard?: string;
  extensions: string[];
  displayStandard: string;
};

export const NATIVE_PROFILES: Record<NativeLanguage, NativeProfile> = {
  c: { language: "c", label: "C", compiler: "gcc-head-c", standard: "-std=c17", extensions: [".c"], displayStandard: "C17" },
  cpp: { language: "cpp", label: "C++", compiler: "gcc-head", standard: "-std=c++20", extensions: [".cpp"], displayStandard: "C++20" },
  csharp: { language: "csharp", label: "C#", compiler: "mono-6.12.0.199", extensions: [".cs"], displayStandard: "C# · Mono 6.12" },
};

export function languageForFile(fileName: string): NativeLanguage | "python" | "unknown" {
  const extension = fileName.toLowerCase().slice(fileName.lastIndexOf("."));
  if (extension === ".py") return "python";
  for (const profile of Object.values(NATIVE_PROFILES)) {
    if (profile.extensions.includes(extension)) return profile.language;
  }
  return "unknown";
}

export function isRunnableFile(fileName: string) {
  return languageForFile(fileName) !== "unknown";
}

export function nativeStarter(language: NativeLanguage, fileName: string) {
  if (language === "c") return `#include <stdio.h>\n\nint main(void) {\n    printf("Hello from C!\\n");\n    return 0;\n}\n`;
  if (language === "cpp") return `#include <iostream>\n\nint main() {\n    std::cout << "Hello from C++!\\n";\n    return 0;\n}\n`;
  return `using System;\n\nclass Program {\n    static void Main() {\n        Console.WriteLine("Hello from C#!");\n    }\n}\n`;
}

export type NativeCompileResult = {
  ok: boolean;
  compilerOutput: string;
  compilerError: string;
  compilerMessage: string;
  programOutput: string;
  programError: string;
  programMessage: string;
  status: string;
};

type WandboxResponse = { status?: string; compiler_output?: string; compiler_error?: string; compiler_message?: string; program_output?: string; program_error?: string; program_message?: string };

export function nativeCompilerFlags(language: NativeLanguage) {
  const standard = NATIVE_PROFILES[language].standard;
  return standard ?? "";
}

export async function compileAndRunNative(
  language: NativeLanguage,
  source: string,
  stdin = "",
  signal?: AbortSignal,
): Promise<NativeCompileResult> {
  const profile = NATIVE_PROFILES[language];
  if (window.devlabRuntime?.isDesktop) {
    try {
      const local = await window.devlabRuntime.runLocal({ language, source, stdin });
      if (!local.unavailable) return local;
    } catch {
      // Fall through to the Online runtime when a local tool is unavailable.
    }
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 45_000);
  let response: Response;
  try {
    response = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: signal ?? controller.signal,
      body: JSON.stringify({
        compiler: profile.compiler,
        code: source,
        stdin,
        "compiler-option-raw": nativeCompilerFlags(language),
        "runtime-option-raw": "",
      }),
    });
  } catch (error) {
    window.clearTimeout(timeout);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error(`${profile.label} compiler service is unavailable. Check your network connection and try again.`);
  }
  window.clearTimeout(timeout);
  if (!response.ok) throw new Error(`${profile.label} compiler service returned HTTP ${response.status}.`);
  const result = (await response.json()) as WandboxResponse;
  const compilerError = result.compiler_error ?? "";
  const programError = result.program_error ?? "";
  return {
    ok: result.status === "0" && !compilerError && !programError,
    compilerOutput: result.compiler_output ?? "",
    compilerError,
    compilerMessage: result.compiler_message ?? "",
    programOutput: result.program_output ?? "",
    programError,
    programMessage: result.program_message ?? "",
    status: result.status ?? "unknown",
  };
}
