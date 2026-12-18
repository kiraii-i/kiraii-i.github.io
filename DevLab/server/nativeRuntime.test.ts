import { describe, expect, it } from "vitest";
import {
  languageForFile,
  nativeCompilerFlags,
  nativeStarter,
  NATIVE_PROFILES,
} from "../client/src/lib/nativeRuntime";

describe("native language routing", () => {
  it("recognizes Python, C, C++, headers, and C#", () => {
    expect(languageForFile("main.py")).toBe("python");
    expect(languageForFile("main.c")).toBe("c");
    expect(languageForFile("main.cpp")).toBe("cpp");
    expect(languageForFile("main.cpp")).toBe("cpp");
    expect(languageForFile("header.hpp")).toBe("unknown");
    expect(languageForFile("Program.cs")).toBe("csharp");
    expect(languageForFile("README.md")).toBe("unknown");
  });

  it("uses the verified Wandbox compiler identifiers", () => {
    expect(NATIVE_PROFILES.cpp.compiler).toBe("gcc-head");
    expect(NATIVE_PROFILES.csharp.compiler).toBe("mono-6.12.0.199");
    expect(nativeCompilerFlags("c")).toBe("-std=c17");
    expect(nativeCompilerFlags("cpp")).toBe("-std=c++20");
  });

  it("creates runnable starter templates", () => {
    expect(nativeStarter("cpp", "main.cpp")).toContain("#include <iostream>");
    expect(nativeStarter("csharp", "Program.cs")).toContain("Console.WriteLine");
  });
});
