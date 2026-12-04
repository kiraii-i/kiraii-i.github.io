import { Check, Download, LoaderCircle, Package, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { PackageStatus } from "@/lib/pythonRuntime";

type Props = {
  open: boolean;
  packages: string[];
  statuses: Record<string, PackageStatus>;
  onInstall: (packageName: string) => void;
  onRemove: (packageName: string) => void;
  onClose: () => void;
};

const suggestions = ["numpy", "pandas", "matplotlib", "requests"];
const packagePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9_,.-]+\])?(?:\s*(?:===|==|~=|!=|>=|<=|>|<)\s*[A-Za-z0-9.*+_-]+)?$/;

export default function PackageManager({ open, packages, statuses, onInstall, onRemove, onClose }: Props) {
  const [packageName, setPackageName] = useState("");
  const [validationError, setValidationError] = useState("");
  if (!open) return null;

  const install = (event: FormEvent) => {
    event.preventDefault();
    const normalized = packageName.trim();
    if (!packagePattern.test(normalized)) {
      setValidationError("Enter a package name, optionally with a version such as requests==2.32.3.");
      return;
    }
    if (packages.includes(normalized)) {
      setValidationError("That package is already in this workspace.");
      return;
    }
    setValidationError("");
    onInstall(normalized);
    setPackageName("");
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="package-modal" role="dialog" aria-modal="true" aria-labelledby="package-title">
        <header className="modal-header">
          <div className="modal-heading-icon"><Package size={18} /></div>
          <div><h2 id="package-title">Python packages</h2><p>Add packages to this browser workspace</p></div>
          <button className="modal-close" onClick={onClose} aria-label="Close package manager"><X size={17} /></button>
        </header>
        <form className="package-form" onSubmit={install}>
          <label htmlFor="package-name">Package name</label>
          <div className="package-input-row"><input id="package-name" value={packageName} onChange={(event) => { setPackageName(event.target.value); setValidationError(""); }} placeholder="e.g. numpy or requests==2.32.3" autoFocus /><button type="submit" disabled={!packageName.trim()}><Plus size={15} />Install</button></div>
          {validationError && <div className="package-validation">{validationError}</div>}
        </form>
        <div className="package-suggestions"><span>QUICK ADD</span>{suggestions.map((name) => <button key={name} onClick={() => { setPackageName(name); setValidationError(""); }}>{name}</button>)}</div>
        <div className="package-list-heading"><span>WORKSPACE PACKAGES</span><span>{packages.length}</span></div>
        <div className="package-list">
          {packages.length ? packages.map((name) => {
            const status = statuses[name];
            return <div className="package-row" key={name}><div className="package-row-icon"><Package size={14} /></div><div className="package-row-copy"><strong>{name}</strong><span className={status?.state === "error" ? "package-error-text" : ""}>{status?.message ?? (status?.state === "installed" ? "Installed in this browser session" : "Will load when you run code")}</span></div>{status?.state === "installing" ? <LoaderCircle className="package-spinner" size={15} /> : status?.state === "installed" ? <Check className="package-ready" size={15} /> : <button className="package-remove" onClick={() => onRemove(name)} aria-label={`Remove ${name}`} title="Remove from workspace"><X size={14} /></button>}</div>;
          }) : <div className="package-empty"><Download size={18} /><strong>No packages yet</strong><span>Add one above. Compatible packages install into the browser’s WebAssembly runtime.</span></div>}
        </div>
        <div className="package-footnote">Pyodide packages and pure-Python wheels are supported. Packages requiring native OS binaries may not work. Package files are stored in this browser; refresh the page to unload a removed package.</div>
      </section>
    </div>
  );
}
