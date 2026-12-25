import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";
import { SERVER } from "./server";
import "../styles/download.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

document.title = `Download ${SERVER.name}`;

createRoot(root).render(
  <StrictMode>
    <DownloadPage />
    <Toasts />
  </StrictMode>,
);
