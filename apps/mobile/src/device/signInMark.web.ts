// Only for looking at the app in a browser during development.
export const signInMark = {
  isFor: (_token: string) => true,
  set: (_token: string) => {},
  remove: () => {},
};
