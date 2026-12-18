import { Check, Download, LoaderCircle, Package, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { C_LIBRARY_CATALOG } from "@/lib/cRuntime";
import { packageIdentity, type PackageStatus } from "@/lib/pythonRuntime";

type Props = {
  open: boolean;
  pythonPackages: string[];
  pythonStatuses: Record<string, PackageStatus>;
  pythonBusy: boolean;
  cLibraries: string[];
  onInstallPython: (packageName: string) => void;
  onRemovePython: (packageName: string) => void;
  onAddCLibrary: (libraryId: string) => void;
  onRemoveCLibrary: (libraryId: string) => void;
  onClose: () => void;
};

type ManagerTab = "python" | "c" | "cpp" | "csharp";

const pythonSuggestions = [
  { name: "numpy", summary: "Arrays and numerical computing" },
  { name: "pandas", summary: "Tables and data analysis" },
  { name: "matplotlib", summary: "Charts and plotting" },
  { name: "scipy", summary: "Scientific algorithms" },
  { name: "sympy", summary: "Symbolic mathematics" },
  { name: "scikit-learn", summary: "Machine-learning tools" },
  { name: "pillow", summary: "Image processing" },
  { name: "requests", summary: "HTTP requests" },
  { name: "beautifulsoup4", summary: "HTML parsing" },
  { name: "networkx", summary: "Graph algorithms" },
];

const packagePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9_,.-]+\])?(?:\s*(?:===|==|~=|!=|>=|<=|>|<)\s*[A-Za-z0-9.*+_-]+)?$/;

export default function PackageManager({
  open,
  pythonPackages,
  pythonStatuses,
  pythonBusy,
  cLibraries,
  onInstallPython,
  onRemovePython,
  onAddCLibrary,
  onRemoveCLibrary,
  onClose,
}: Props) {
  const [tab, setTab] = useState<ManagerTab>("python");
  const [packageName, setPackageName] = useState("");
  const [validationError, setValidationError] = useState("");

  if (!open) return null;

  const install = (event: FormEvent) => {
    event.preventDefault();
    const normalized = packageName.trim();
    if (!packagePattern.test(normalized)) {
      setValidationError(
        "Enter a package name, optionally with a version such as requests==2.32.3.",
      );
      return;
    }
    if (
      pythonPackages.some(
        (item) => item.toLowerCase() === normalized.toLowerCase(),
      )
    ) {
      setValidationError("That package is already in this workspace.");
      return;
    }
    setValidationError("");
    onInstallPython(normalized);
    setPackageName("");
  };

  const addSuggestion = (name: string) => {
    if (
      !pythonBusy &&
      !pythonPackages.some(
        (item) => packageIdentity(item) === packageIdentity(name),
      )
    ) {
      onInstallPython(name);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="package-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="package-title"
      >
        <header className="modal-header">
          <div className="modal-heading-icon">
            <Package size={18} />
          </div>
          <div>
            <h2 id="package-title">Libraries &amp; packages</h2>
            <p>Manage dependencies used by the browser runtimes</p>
          </div>
          <button
            className="modal-close"
            onClick={onClose}
            aria-label="Close package manager"
          >
            <X size={17} />
          </button>
        </header>

        <div
          className="package-tabs"
          role="tablist"
          aria-label="Language package manager"
        >
          <button
            role="tab"
            aria-selected={tab === "python"}
            className={tab === "python" ? "package-tab-active" : ""}
            onClick={() => setTab("python")}
          >
            Python <span>{pythonPackages.length}</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === "c"}
            className={tab === "c" ? "package-tab-active" : ""}
            onClick={() => setTab("c")}
          >
            C <span>{cLibraries.length}</span>
          </button>
          <button role="tab" aria-selected={tab === "cpp"} className={tab === "cpp" ? "package-tab-active" : ""} onClick={() => setTab("cpp")}>C++ <span>STL</span></button>
          <button role="tab" aria-selected={tab === "csharp"} className={tab === "csharp" ? "package-tab-active" : ""} onClick={() => setTab("csharp")}>C# <span>BCL</span></button>
        </div>

        {tab === "python" ? (
          <>
            <form className="package-form" onSubmit={install}>
              <label htmlFor="package-name">
                Add a Pyodide or compatible PyPI package
              </label>
              <div className="package-input-row">
                <input
                  id="package-name"
                  value={packageName}
                  onChange={(event) => {
                    setPackageName(event.target.value);
                    setValidationError("");
                  }}
                  placeholder="e.g. numpy or requests==2.32.3"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!packageName.trim() || pythonBusy}
                >
                  <Plus size={15} /> Add &amp; install
                </button>
              </div>
              {validationError && (
                <div className="package-validation">{validationError}</div>
              )}
            </form>

            <div className="package-suggestions">
              <span>QUICK INSTALL</span>
              {pythonSuggestions.map(({ name, summary }) => {
                const alreadyAdded = pythonPackages.some(
                  (item) => packageIdentity(item) === packageIdentity(name),
                );
                return (
                  <button
                    key={name}
                    type="button"
                    title={summary}
                    disabled={alreadyAdded || pythonBusy}
                    onClick={() => addSuggestion(name)}
                  >
                    {alreadyAdded ? <Check size={11} /> : <Plus size={11} />}
                    {name}
                  </button>
                );
              })}
            </div>

            <div className="package-list-heading">
              <span>PYTHON WORKSPACE</span>
              <span>{pythonPackages.length}</span>
            </div>
            <div className="package-list">
              {pythonPackages.length ? (
                pythonPackages.map((name) => {
                  const status = pythonStatuses[name];
                  return (
                    <div className="package-row" key={name}>
                      <div className="package-row-icon">
                        <Package size={14} />
                      </div>
                      <div className="package-row-copy">
                        <strong>{name}</strong>
                        <span
                          className={
                            status?.state === "error" ? "package-error-text" : ""
                          }
                        >
                          {status?.message ??
                            (status?.state === "installed"
                              ? "Installed in this browser session"
                              : "Saved · will install before the next run")}
                        </span>
                      </div>
                      {status?.state === "installing" ? (
                        <LoaderCircle className="package-spinner" size={15} />
                      ) : (
                        <>
                          {status?.state === "installed" ? (
                            <Check className="package-ready" size={15} />
                          ) : (
                            <button
                              className="package-retry"
                              disabled={pythonBusy}
                              onClick={() => onInstallPython(name)}
                              title="Install or retry this package"
                            >
                              {status?.state === "error" ? "Retry" : "Install"}
                            </button>
                          )}
                          <button
                            className="package-remove"
                            disabled={pythonBusy}
                            onClick={() => onRemovePython(name)}
                            aria-label={`Remove ${name}`}
                            title="Remove this package"
                          >
                            <X size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="package-empty">
                  <Download size={18} />
                  <strong>No Python packages added</strong>
                  <span>Choose a quick install or enter a package name above.</span>
                </div>
              )}
            </div>
            <div className="package-footnote">
              Pyodide packages and pure-Python or WebAssembly wheels can be
              installed. Native desktop binaries are not compatible. Removing
              an installed package resets the Python session and reloads the
              remaining packages.
            </div>
          </>
        ) : tab === "c" ? (
          <>
            <div className="c-library-intro">
              These are real C standard-library headers supplied by GCC.
              Selected headers are added to the compile request automatically;
              Math also links <code>libm</code>.
            </div>
            <div className="package-list-heading">
              <span>AVAILABLE IN GCC</span>
              <span>{C_LIBRARY_CATALOG.length}</span>
            </div>
            <div className="package-list c-library-catalog">
              {C_LIBRARY_CATALOG.map((library) => {
                const selected = cLibraries.includes(library.id);
                return (
                  <div className="package-row c-library-row" key={library.id}>
                    <div className="package-row-icon">
                      <Package size={14} />
                    </div>
                    <div className="package-row-copy">
                      <strong>
                        {library.name} <code>&lt;{library.header}&gt;</code>
                      </strong>
                      <span>{library.description}</span>
                    </div>
                    {selected ? (
                      <button
                        className="package-remove"
                        onClick={() => onRemoveCLibrary(library.id)}
                        aria-label={`Remove ${library.name}`}
                        title="Remove from C builds"
                      >
                        <X size={14} />
                      </button>
                    ) : (
                      <button
                        className="package-retry"
                        onClick={() => onAddCLibrary(library.id)}
                        title="Add to C builds"
                      >
                        Add
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="package-footnote">
              C headers come with the remote GCC compiler, so there is no
              package download step. Manage which headers and linker flags
              DevLab adds to each C build. Third-party libraries are not
              advertised unless they are available in that compiler environment.
            </div>
          </>
        ) : (
          <>
            <div className="c-library-intro">
              {tab === "cpp" ? "C++ standard library (STL) is supplied by GCC and is available without a download." : "C# Base Class Library is supplied by Mono and is available without a NuGet download."}
            </div>
            <div className="package-list-heading"><span>{tab === "cpp" ? "C++ STANDARD LIBRARY" : "C# BASE CLASS LIBRARY"}</span><span>BUILT-IN</span></div>
            <div className="package-list c-library-catalog">
              {(tab === "cpp" ? ["iostream", "vector", "string", "algorithm", "map", "set", "memory", "filesystem", "cmath", "chrono"] : ["System", "System.Collections.Generic", "System.IO", "System.Linq", "System.Math", "System.Net.Http", "System.Text", "System.Threading.Tasks"]).map((name) => (
                <div className="package-row c-library-row" key={name}>
                  <div className="package-row-icon"><Package size={14} /></div>
                  <div className="package-row-copy"><strong>{name}</strong><span>Compiler-provided standard library; no package installation required.</span></div>
                  <Check className="package-ready" size={15} />
                </div>
              ))}
            </div>
            <div className="package-footnote">Third-party C++ packages and NuGet packages are not installed by this browser-only workspace. Add includes or using directives directly and use a compatible remote compiler environment.</div>
          </>
        )}
      </section>
    </div>
  );
}
