import { DOWNLOADS } from "../download/server";
import { showSite } from "../site/showSite";
import { LandingPage } from "./LandingPage";
import "../styles/landing.css";

// The downloads used to be a part of this page, and bookmarks and open tabs of the app still lead there.
// Where this page is already open, they only scroll to its section with that id.
if (window.location.hash === "#downloads") window.location.replace(DOWNLOADS);
else showSite(<LandingPage />);
