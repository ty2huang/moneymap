import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { newQueryClient } from "../app/queries";
import { goToOwnAddress } from "../cloud/address";
import { Toasts } from "../ui/toast";

export function showSite(page: ReactNode) {
  const root = document.getElementById("root");
  if (!root) throw new Error("The page has no #root");
  if (goToOwnAddress()) return;
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={newQueryClient()}>{page}</QueryClientProvider>
      <Toasts />
    </StrictMode>,
  );
}
