export const C_COMPILER = "gcc-head-c";
export const C_COMPILER_LABEL = "GCC 17 · Wandbox";
export const C_COMPILER_API = "https://wandbox.org/api/compile.json";

export type CLibrary = {
  id: string;
  name: string;
  header: string;
  description: string;
  compilerFlags?: string[];
};

// These headers are part of the C toolchain, not downloaded third-party packages.
// The math profile additionally links GCC's standard libm with -lm.
export const C_LIBRARY_CATALOG: CLibrary[] = [
  { id: "stdio", name: "Standard I/O", header: "stdio.h", description: "printf, scanf, files, and streams." },
  { id: "stdlib", name: "Utilities & memory", header: "stdlib.h", description: "Allocation, conversions, sorting, and process utilities." },
  { id: "string", name: "Strings & memory", header: "string.h", description: "String operations and memory helpers." },
  { id: "math", name: "Math", header: "math.h", description: "Math functions, linked with the standard libm library.", compilerFlags: ["-lm"] },
  { id: "time", name: "Time & date", header: "time.h", description: "Clock, calendar, and time conversion functions." },
  { id: "ctype", name: "Character tests", header: "ctype.h", description: "Character classification and case conversion." },
  { id: "stdint", name: "Fixed-width integers", header: "stdint.h", description: "Portable integer types such as int32_t and uint64_t." },
  { id: "stdbool", name: "Boolean type", header: "stdbool.h", description: "The bool, true, and false macros." },
  { id: "assert", name: "Assertions", header: "assert.h", description: "Runtime assertions for debugging programs." },
  { id: "errno", name: "Error codes", header: "errno.h", description: "Standard error reporting through errno." },
  { id: "limits", name: "Type limits", header: "limits.h", description: "Integer range limits for the current platform." },
  { id: "float", name: "Floating-point limits", header: "float.h", description: "Floating-point precision and range constants." },
  { id: "stddef", name: "Common definitions", header: "stddef.h", description: "size_t, ptrdiff_t, and NULL." },
];

export function prepareCSource(source: string, libraryIds: string[]) {
  const requested = C_LIBRARY_CATALOG.filter((library) => libraryIds.includes(library.id));
  const presentHeaders = new Set(
    Array.from(source.matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm), (match) => match[1]),
  );
  const missingHeaders = requested
    .map((library) => library.header)
    .filter((header, index, headers) => headers.indexOf(header) === index && !presentHeaders.has(header));
  return missingHeaders.length
    ? `${missingHeaders.map((header) => `#include <${header}>`).join("\n")}\n\n${source}`
    : source;
}

export function getCCompilerFlags(libraryIds: string[]) {
  const flags = C_LIBRARY_CATALOG
    .filter((library) => libraryIds.includes(library.id))
    .flatMap((library) => library.compilerFlags ?? []);
  return ["-std=c17", ...new Set(flags)].join(" ");
}

export type CCompileResult = {
  ok: boolean;
  compilerOutput: string;
  compilerError: string;
  compilerMessage: string;
  programOutput: string;
  programError: string;
  programMessage: string;
};

type WandboxResponse = {
  status?: string;
  compiler_output?: string;
  compiler_error?: string;
  compiler_message?: string;
  program_output?: string;
  program_error?: string;
  program_message?: string;
};

export async function compileAndRunC(
  source: string,
  stdin = "",
  libraryIds: string[] = [],
): Promise<CCompileResult> {
  const response = await fetch(C_COMPILER_API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      compiler: C_COMPILER,
      code: prepareCSource(source, libraryIds),
      stdin,
      "compiler-option-raw": getCCompilerFlags(libraryIds),
      "runtime-option-raw": "",
    }),
  });
  if (!response.ok) throw new Error(`C compiler service returned HTTP ${response.status}.`);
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
  };
}
