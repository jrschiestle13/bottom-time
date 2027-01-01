import { useCallback, useEffect, useRef } from "react";
import { Link, Route, Router, Switch, useLocation, useRoute } from "wouter";
import "./App.css";
import { BackupPage } from "./BackupPage";
import { CodePage } from "./CodePage";
import { ComparePage } from "./ComparePage";
import { AddDivePage, EditDivePage } from "./DiveForm";
import { DivePage } from "./DivePage";
import { DivesPage } from "./DivesPage";
import { GlobePage } from "./globe/GlobePage";
import { PlacePage } from "./globe/PlacePage";
import { ImportPage } from "./ImportPage";
import { LogNotice } from "./LoadProblem";
import { LogProvider, useLog } from "./log";
import { Descent, type DescentHandle } from "./motion/Descent";
import { NotFound } from "./NotFound";
import { PhotosPage } from "./PhotosPage";
import { ThemeSwitch } from "./ThemeSwitch";
import { AddTrainingPage, EditTrainingPage } from "./training/TrainingForm";
import { OneTraining, TrainingPage } from "./training/TrainingPage";
import { UnitsProvider } from "./units";
import { WildlifePage } from "./wildlife/WildlifePage";

export function App() {
  // What to ask before leaving, while a page has something that isn't saved yet.
  const unsaved = useRef<string>(undefined);
  const setUnsaved = useCallback((question: string | undefined) => {
    unsaved.current = question;
  }, []);

  const mayLeave = useCallback(() => {
    if (unsaved.current && !window.confirm(unsaved.current)) return false;
    unsaved.current = undefined;
    return true;
  }, []);

  // Links inside the app ask by themselves. This covers closing the page, or reloading it in the browser. Safari on an
  // iPhone may ignore it.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const descent = useRef<DescentHandle>(null);

  return (
    <Router
      aroundNav={(navigate, to, options) => {
        // A link to the page that is open leaves nothing.
        const isHere = to === window.location.pathname + window.location.search;
        if (!isHere && !mayLeave()) return;
        const go = () => {
          navigate(to, options);
          // Going back restores the place by itself, and a filter replaces the address without moving.
          if (!options?.replace) window.scrollTo(0, 0);
        };
        if (isHere || options?.replace) {
          descent.current?.cancel();
          go();
        } else if (!descent.current?.take(to, go)) go();
      }}
    >
      <UnitsProvider>
        <LogProvider>
          <Header />
          <main>
            <Switch>
              <Route path="/dives/new">
                <AddDivePage setUnsaved={setUnsaved} />
              </Route>
              <Route path="/dives/:id/code">{({ id }) => <CodePage key={id} id={id} />}</Route>
              <Route path="/dives/place">
                <PlacePage />
              </Route>
              <Route path="/dives/compare">
                <ComparePage />
              </Route>
              <Route path="/dives/:id/edit">
                {({ id }) => <EditDivePage key={id} id={id} setUnsaved={setUnsaved} />}
              </Route>
              <Route path="/dives/:id">
                {({ id }) => <DivePage id={id} setUnsaved={setUnsaved} />}
              </Route>
              <Route path="/wildlife">
                <WildlifePage />
              </Route>
              <Route path="/training/new">
                <AddTrainingPage setUnsaved={setUnsaved} />
              </Route>
              <Route path="/training/:id/edit">
                {({ id }) => <EditTrainingPage key={id} id={id} setUnsaved={setUnsaved} />}
              </Route>
              <Route path="/training/:id">{({ id }) => <OneTraining key={id} id={id} />}</Route>
              <Route path="/training">
                <TrainingPage />
              </Route>
              <Route path="/import">
                <ImportPage setUnsaved={setUnsaved} />
              </Route>
              <Route path="/photos">
                <PhotosPage setUnsaved={setUnsaved} />
              </Route>
              <Route path="/backup">
                <BackupPage />
              </Route>
              <Route path="/dives">
                <DivesPage />
              </Route>
              <Route path="/">
                <GlobePage setUnsaved={setUnsaved} />
              </Route>
              <Route>
                <NotFound />
              </Route>
            </Switch>
          </main>
          <LogNotice mayLeave={mayLeave} />
          <Descent ref={descent} />
          <Footer />
        </LogProvider>
      </UnitsProvider>
    </Router>
  );
}

function Header() {
  const [here] = useLocation();
  const [adding] = useRoute("/dives/new");
  const [editing] = useRoute("/dives/:id/edit");
  const [importing] = useRoute("/import");
  const [addingTraining] = useRoute("/training/new");
  const [editingTraining] = useRoute("/training/:id/edit");
  return (
    <header className="header">
      <Link href="/" className="header-name">
        <img src="/logo-small.svg" alt="" width="36" height="36" />
        <span>Bottom Time</span>
      </Link>
      <nav>
        <Link href="/" className="header-link" aria-current={here === "/" && "page"}>
          Globe
        </Link>
        <Link
          href="/dives"
          className="header-link"
          aria-current={here === "/dives" ? "page" : here.startsWith("/dives/")}
        >
          Dives
        </Link>
      </nav>
      <ThemeSwitch />
      {/* These have a main button of their own, and there is only ever one. */}
      {!adding &&
        !editing &&
        !importing &&
        !addingTraining &&
        !editingTraining &&
        !["/dives/compare", "/dives/place", "/photos"].includes(here) && (
          <Link href="/dives/new" className="button button-main">
            Add dive
          </Link>
        )}
    </header>
  );
}

function Footer() {
  const { photos, canKeepPhotos } = useLog();
  const [here] = useLocation();
  const link = (to: string, name: string) => (
    <Link href={to} aria-current={here === to && "page"}>
      {name}
    </Link>
  );
  return (
    <footer className="footer">
      {link("/training", "Training")}
      {link("/wildlife", "Wildlife")}
      {link("/import", "Import")}
      {link("/backup", "Backup")}
      {/* Last, so that the others stay in place when it is known. */}
      {(canKeepPhotos || photos.length > 0) && link("/photos", "Photos")}
    </footer>
  );
}
