import { QueryClient } from "@tanstack/react-query";

// Otherwise changes that are made offline would wait without a word, and be sent whenever the connection is back.
export const newQueryClient = () =>
  new QueryClient({ defaultOptions: { mutations: { networkMode: "always" } } });
