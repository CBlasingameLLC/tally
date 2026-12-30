import React from "react";
import ReactDOM from "react-dom/client";
import "../styles/index.css";
import { setFeelPlayer, startFeel } from "../lib/feel";
import { ChatApp } from "./App";
import { host } from "./host";

// Buzzes only. Messages makes its own sounds, and these screens open in the
// middle of a conversation.
setFeelPlayer((_, buzz) => {
  if (buzz) host.buzz(buzz).catch(() => {});
});
startFeel();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ChatApp />
  </React.StrictMode>,
);
