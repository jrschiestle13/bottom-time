import { useCallback, useRef } from "react";
import { Link, Redirect, Route, Router, Switch, useRoute } from "wouter";
import "./App.css";
import { AddDivePage, EditDivePage } from "./DiveForm";
import { DivesPage } from "./DivesPage";
import { LogProvider, useLog } from "./log";
import { UnitsProvider } from "./units";

export function App() {
  // Set while a form holds changes that aren't saved yet.
  const unsaved = useRef(false);
  const setUnsaved = useCallback((value: boolean) => {
    unsaved.current = value;
  }, []);

  return (
    <Router
      aroundNav={(navigate, to, options) => {
        if (unsaved.current && !window.confirm("Leave without saving this dive?")) return;
        unsaved.current = false;
        navigate(to, options);
      }}
    >
      <UnitsProvider>
        <LogProvider>
          <Header />
          <main>
            <LoadProblem />
            <Switch>
              <Route path="/dives/new">
                <AddDivePage setUnsaved={setUnsaved} />
              </Route>
              <Route path="/dives/:id/edit">
                {({ id }) => <EditDivePage key={id} id={id} setUnsaved={setUnsaved} />}
              </Route>
              <Route path="/dives">
                <DivesPage />
              </Route>
              {/* The globe goes here: issue #13. */}
              <Route path="/">
                <Redirect to="/dives" replace />
              </Route>
              <Route>
                <NotFound />
              </Route>
            </Switch>
          </main>
        </LogProvider>
      </UnitsProvider>
    </Router>
  );
}

function Header() {
  const [adding] = useRoute("/dives/new");
  const [editing] = useRoute("/dives/:id/edit");
  return (
    <header className="header">
      <Link href="/" className="header-name">
        Bottom Time
      </Link>
      {/* A form has its own main button, and there is only ever one. */}
      {!adding && !editing && (
        <Link href="/dives/new" className="button button-main">
          Add dive
        </Link>
      )}
    </header>
  );
}

function LoadProblem() {
  const { problem, reload } = useLog();
  if (!problem) return null;
  return (
    <div role="alert" className="notice">
      <p>{problem}</p>
      <button type="button" className="button" onClick={reload}>
        Try again
      </button>
    </div>
  );
}

export function NotFound() {
  return (
    <>
      <h1 className="heading">Nothing here</h1>
      <p className="notice">
        <Link href="/dives">Go to your dives</Link>
      </p>
    </>
  );
}
