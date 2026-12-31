import { DOWNLOADS } from "../download/server";
import { showSite } from "../site/showSite";
import { LandingPage } from "./LandingPage";
import "../styles/landing.css";

// The downloads used to be a part of this page, and bookmarks and open tabs of the app still lead there.
const leadsToDownloads = () => window.location.hash === "#downloads";

if (leadsToDownloads()) window.location.replace(DOWNLOADS);
else {
  // Where this page is already open, such a bookmark only changes the hash.
  window.addEventListener("hashchange", () => {
    if (leadsToDownloads()) window.location.replace(DOWNLOADS);
  });
  showSite(<LandingPage />);
}
