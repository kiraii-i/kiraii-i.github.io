export {};
declare global {
  interface Window {
    __MANUS_CONFIG__?: {
      projectId: string; oauthPortalUrl: string; apiUrl: string; apiBrowserKey: string;
    };
    devlabRuntime?: {
      isDesktop: boolean;
      getStatus: () => Promise<{
        platform: string;
        desktop: boolean;
        online: boolean;
        tools: Record<string, { available: boolean; executable: string | null }>;
      }>;
      runLocal: (payload: { language: "c" | "cpp" | "csharp"; source: string; stdin?: string }) => Promise<{
        ok: boolean;
        unavailable?: boolean;
        compilerOutput: string;
        compilerError: string;
        compilerMessage: string;
        programOutput: string;
        programError: string;
        programMessage: string;
        status: string;
      }>;
    };
  }
}
