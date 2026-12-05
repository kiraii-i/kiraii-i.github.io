export const C_COMPILER = "gcc-head-c";
export const C_COMPILER_LABEL = "GCC 17 · Wandbox";
export const C_COMPILER_API = "https://wandbox.org/api/compile.json";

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

export async function compileAndRunC(source: string, stdin = ""): Promise<CCompileResult> {
  const response = await fetch(C_COMPILER_API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      compiler: C_COMPILER,
      code: source,
      stdin,
      "compiler-option-raw": "-std=c17",
      "runtime-option-raw": "",
    }),
  });
  if (!response.ok) throw new Error(`C compiler service returned HTTP ${response.status}.`);
  const result = (await response.json()) as WandboxResponse;
  // Wandbox mirrors normal stdout in `program_message` for successful runs.
  // Only the explicit *_error fields are diagnostics; treating *_message as
  // stderr duplicates output and incorrectly marks a successful run red.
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
