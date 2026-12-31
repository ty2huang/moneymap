import { INSTALL_GUIDE } from "./server";

export const WindowsWarning = () => (
  <>
    If Windows warns you, choose More info, then Run anyway.{" "}
    <a href={`${INSTALL_GUIDE}#why-windows-warns-you`}>Why?</a>
  </>
);
