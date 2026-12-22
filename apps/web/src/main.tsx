import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LocalApp } from "./app/LocalApp";
import { CloudApp } from "./cloud/CloudApp";
import "./styles/index.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

const queryClient = new QueryClient();
// Builds only include the one they use.
const App = import.meta.env.MODE === "local" ? LocalApp : CloudApp;

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
