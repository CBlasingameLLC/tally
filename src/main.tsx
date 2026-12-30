import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import { startFeel } from "./lib/feel";
import { isNativePlatform } from "./lib/platform";
import "./styles/index.css";

async function start() {
  // Before the first render, so screens see what this phone can do.
  if (isNativePlatform()) (await import("./features/native")).startNative();
  startFeel();
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </React.StrictMode>,
  );
}

void start();
