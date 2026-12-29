/** Where the app's pages start. On a home computer there's nothing else at its address. */
export const APP_ROOT = import.meta.env.MODE === "home" ? "/" : "/app/";
