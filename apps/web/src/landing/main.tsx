import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { newQueryClient } from "../app/queries";
import { Toasts } from "../ui/toast";
import { LandingPage } from "./LandingPage";
import "../styles/landing.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={newQueryClient()}>
      <LandingPage />
    </QueryClientProvider>
    <Toasts />
  </StrictMode>,
);
