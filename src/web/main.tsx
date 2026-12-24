import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter-tight/wght.css";
import "./tokens.css";
import "./base.css";
import { App } from "./App";
import { isInstalled } from "./offline";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Lets it open without a connection, and take shared files once installed.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const register = () => navigator.serviceWorker.register("/sw.js").catch(console.error);
  if (isInstalled()) register();
  else window.addEventListener("appinstalled", register);
}
