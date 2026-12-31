import { showSite } from "../site/showSite";
import { DownloadPage } from "./DownloadPage";
import { visitorSystem } from "./visitorSystem";
import "../styles/download.css";

showSite(<DownloadPage system={visitorSystem(navigator)} />);
