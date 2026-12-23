import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";
import "../styles/download.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <DownloadPage />
    <Toasts />
  </StrictMode>,
);
