import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { appName, isStaging } from "./edition";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

document.title = appName;
document.documentElement.classList.toggle("staging", isStaging);

// The server is on this computer, so being offline doesn't matter.
const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: "always" }, mutations: { networkMode: "always" } },
});

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <main>
        <App />
      </main>
    </QueryClientProvider>
  </StrictMode>,
);
