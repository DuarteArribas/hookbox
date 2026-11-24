import { useBin } from "./bin/useBin";
import { BinError } from "./components/BinError";
import { BinPanel } from "./components/BinPanel";

export default function App() {
  const { state, retry } = useBin();

  return (
    <div className="terminal">
      <header className="titlebar">
        <span className="titlebar-dots" aria-hidden="true">
          ● ● ●
        </span>
        <h1>hookbox</h1>
      </header>
      <main className="screen">
        {state.status === "loading" && (
          <p>
            <span className="prompt">$</span> opening your bin{" "}
            <span className="cursor" aria-hidden="true" />
          </p>
        )}
        {state.status === "error" && <BinError error={state.error} onRetry={retry} />}
        {state.status === "ready" && (
          <BinPanel bin={state.bin} replacedExpired={state.replacedExpired} />
        )}
      </main>
    </div>
  );
}
