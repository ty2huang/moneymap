import { Empty } from "../ui/Card";
import { Page } from "../ui/Page";

interface Props {
  // Such as "transaction".
  what: string;
  onBack: () => void;
}

// In place of a page about something that isn't there anymore.
export const MissingPage = ({ what, onBack }: Props) => (
  <Page title={what.charAt(0).toUpperCase() + what.slice(1)} onBack={onBack}>
    <Empty icon="trash" title="Not here anymore" text={`Someone has deleted this ${what}.`} />
  </Page>
);
