import { DevicesPage } from "./DevicesPage";
import { PageButton } from "./PageButton";

export const DevicesButton = () => (
  <PageButton label="Your devices" page={(onBack) => <DevicesPage onBack={onBack} />} />
);
