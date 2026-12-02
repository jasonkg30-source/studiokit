import React from "react";
import ReactDOM from "react-dom/client";
import AppShell from "./AppShell";
import UpdateNotice from "./components/UpdateNotice";
import ErrorBoundary from "./components/ErrorBoundary";
import "./styles.css";
import { applyTheme, storedTheme } from "./theme";

// Apply the saved palette before the first paint so a dark-mode reload never flashes white.
applyTheme(storedTheme());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AppShell />
      <UpdateNotice />
    </ErrorBoundary>
  </React.StrictMode>,
);
