export default function App() {
  return (
    <div className="terminal">
      <header className="titlebar">
        <span className="titlebar-dots" aria-hidden="true">
          ● ● ●
        </span>
        <h1>hookbox</h1>
      </header>
      <main className="screen">
        <p>
          <span className="prompt">$</span> hookbox
        </p>
        <p className="dim">webhook inbox: get a URL, send requests to it, inspect them.</p>
        <p>
          <span className="prompt">$</span> <span className="cursor" aria-hidden="true" />
        </p>
      </main>
    </div>
  );
}
