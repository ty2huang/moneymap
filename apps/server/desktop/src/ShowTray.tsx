import { useTray } from "./useStatus";

export function ShowTray() {
  const { isHidden, show } = useTray();
  return (
    isHidden && (
      <button type="button" className="link-subtle show-tray" onClick={show}>
        Show the tray icon
      </button>
    )
  );
}
