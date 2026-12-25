// For the ref of something that should get focus as it appears.
export const focusOnMount = (el: HTMLElement | null) => el?.focus();

// The same, for something that takes the place of the button that opened it.
export const focusIfLost = (el: HTMLElement | null) => {
  if (document.activeElement === document.body) el?.focus();
};

// The button that opens a record's menu, which needs the record's id as its data-menu-for.
export const menuButton = (id: string) =>
  document.querySelector<HTMLElement>(`[data-menu-for="${CSS.escape(id)}"]`);
export const mainButton = () => document.querySelector<HTMLElement>(".page-actions button");
export const menuButtonOrMain = (id: string) => menuButton(id) ?? mainButton();
