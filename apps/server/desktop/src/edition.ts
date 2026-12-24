// The app opens the page of a staging server with ?staging.
export const isStaging = new URLSearchParams(location.search).has("staging");

export const appName = isStaging ? "MoneyMap Server (Staging)" : "MoneyMap Server";
