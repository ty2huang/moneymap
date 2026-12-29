import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LocalApp } from "./app/LocalApp";
import { newQueryClient } from "./app/queries";
import { pageAtOwnAddress } from "./cloud/address";
import { CloudApp } from "./cloud/CloudApp";
import { watchForInvites } from "./cloud/invite";
import "./styles/index.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

const queryClient = newQueryClient();
// Builds only include the one they use.
const App = import.meta.env.MODE === "home" ? LocalApp : CloudApp;

const elsewhere = pageAtOwnAddress(window.location.href);
if (elsewhere) {
  window.location.replace(elsewhere);
} else {
  watchForInvites();
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}
