import { useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { OnlineState } from "./OnlineState";
import { ServerCard, ServerRow } from "./ServerCard";
import { useServerStatus } from "./serverStatus";

// In local mode, which has no Household page to show this on.
export function HomeServerPage() {
  const isOwner = useHouseholdState((s) => s.role === "owner");
  const isOnline = useHouseholdState((s) => s.outage === "none");
  const { data: status } = useServerStatus();
  return (
    <div className="hh-page">
      <PageHeader
        title="Home server"
        subtitle="The computer that keeps your household’s records."
        canEdit
      />
      <ServerCard
        computer="your home computer"
        isOwner={isOwner}
        row={
          <ServerRow icon="computer" title="Home computer">
            <OnlineState isOnline={isOnline} />
            {isOwner && status?.version && ` · version ${status.version}`}
          </ServerRow>
        }
      />
    </div>
  );
}
