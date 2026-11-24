import { useBin } from "./bin/useBin";
import { BinError } from "./components/BinError";
import { BinPage } from "./components/BinPage";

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
          <BinPage
            key={state.bin.binId}
            bin={state.bin}
            viewToken={state.viewToken}
            replacedExpired={state.replacedExpired}
            onDiscarded={retry}
          />
        )}
      </main>
    </div>
  );
}
