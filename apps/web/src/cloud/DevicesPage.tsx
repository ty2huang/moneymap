import { isSameKey, keyId } from "@moneymap/client/cloud/devices";
import { aboutDevice, signedInText } from "@moneymap/client/cloud/deviceWords";
import { KIND_ICONS } from "@moneymap/client/look/devices";
import type { Device } from "@moneymap/contract/cloud";
import { useState } from "react";
import { PageHeader } from "../app/PageHeader";
import { Dialog } from "../ui/Dialog";
import { menuButton } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import { NARROW, useMedia } from "../ui/media";
import { PlainList } from "../ui/PlainList";
import { useApprovals } from "./Approvals";
import { Card } from "./Card";
import { onceSaved } from "./onceSaved";
import { RenameDialog } from "./RenameDialog";
import { thisDevice } from "./thisDevice";
import { useDevicesChange, useLinked, useRemoveDevice } from "./useDevices";

type Open = { what: "rename" | "remove" | "menu"; device: Device; anchor: Element };

export function DevicesPage() {
  const { linked } = useLinked();
  const isNarrow = useMedia(NARROW);
  const { change } = useDevicesChange();
  const { remove, isSaving: isRemoving } = useRemoveDevice();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const { devices } = linked;
  const isOnly = devices.length === 1;
  const isThis = ({ publicKey }: Device) => isSameKey(publicKey, linked.key.publicKey);
  const opener = (id: string) => () => menuButton(id);

  const rowOf = (device: Device) => {
    const { publicKey, name, kind } = device;
    const id = keyId(publicKey);
    const button = (what: Open["what"], icon: "pencil" | "x" | "more", label: string) => (
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        {...(what !== "remove" && { "data-menu-for": id })}
        {...(what === "menu" && { "aria-haspopup": "menu" })}
        onClick={(e) => setOpen({ what, device, anchor: e.currentTarget })}
      >
        <Icon name={icon} size={what === "menu" ? 18 : 16} />
      </button>
    );
    return (
      <li key={id} className="member-row">
        <span className="device-icon">
          <Icon name={KIND_ICONS[kind]} size={20} />
        </span>
        <div className="member-info">
          <div className="member-name">
            <span className="name-text">{name}</span>
            {isThis(device) && <span className="badge">This device</span>}
          </div>
          <div className="member-email">{aboutDevice(device, isThis(device))}</div>
        </div>
        <div className="row-buttons">
          {isNarrow && !isOnly ? (
            button("menu", "more", `Rename or remove ${name}`)
          ) : (
            <>
              {button("rename", "pencil", `Rename ${name}`)}
              {!isOnly && button("remove", "x", `Remove ${name}`)}
            </>
          )}
        </div>
      </li>
    );
  };

  const opened = open?.device;
  const openedId = opened ? keyId(opened.publicKey) : "";
  return (
    <div className="hh-page">
      <PageHeader title="Your devices" subtitle="They open every household you’re in." canEdit />
      <div className="stack">
        <Waiting />
        <section className="card" aria-label="Your devices">
          <PlainList className="member-list is-first">{devices.map(rowOf)}</PlainList>
          <div className="card-note">
            <Icon name={isOnly ? "alert" : "plus"} size={16} />
            <span>
              {isOnly
                ? `Add a second one, so you can still get in if you lose this ${thisDevice.noun}. Just sign in to MoneyMap on it.`
                : "To add one, sign in to MoneyMap on it."}
            </span>
          </div>
        </section>
      </div>
      {open?.what === "menu" && (
        <Menu
          label={open.device.name}
          anchor={open.anchor}
          entries={[
            {
              label: "Rename",
              icon: "pencil",
              onAction: () => setOpen({ ...open, what: "rename" }),
            },
            {
              label: "Remove",
              icon: "x",
              isDanger: true,
              onAction: () => setOpen({ ...open, what: "remove" }),
            },
          ]}
          onClose={() => setOpen((now) => (now?.what === "menu" ? null : now))}
        />
      )}
      {open?.what === "rename" && (
        <RenameDialog
          title="Rename device"
          label="Name"
          name={open.device.name}
          onSave={(name) =>
            change({
              save: (own) => own.rename(open.device.publicKey, name),
              done: "Device renamed",
            })
          }
          onClose={close}
          returnFocus={opener(openedId)}
        />
      )}
      {open?.what === "remove" && (
        <Dialog
          title={`Remove ${open.device.name}?`}
          size="sm"
          submitLabel="Remove device"
          isDanger
          isBusy={isRemoving}
          onSubmit={() => {
            const { device } = open;
            const removeIt = () =>
              remove(
                device.publicKey,
                <>
                  Removed <strong>{device.name}</strong>
                </>,
                close,
              );
            if (isThis(device)) onceSaved("remove this device", removeIt);
            else removeIt();
          }}
          onClose={close}
          returnFocus={opener(openedId)}
        >
          <p className="confirm-text">
            {isThis(open.device)
              ? "You’re signed out here, and it can’t open any of your households. To use it again, you’d approve it again."
              : "It’s signed out and can’t open any of your households. To use it again, you’d approve it again."}
          </p>
        </Dialog>
      )}
    </div>
  );
}

function Waiting() {
  const { approvals } = useLinked().linked;
  const { ask, decline, isDeclining } = useApprovals();
  if (!approvals.length) return null;
  return (
    <Card title="Waiting for approval" count={approvals.length}>
      <PlainList className="member-list">
        {approvals.map((approval) => (
          <li key={approval.id} className="member-row request-row">
            <span className="device-icon is-late">
              <Icon name={KIND_ICONS[approval.kind]} size={20} />
            </span>
            <div className="member-info">
              <div className="member-name">
                <span className="name-text">{approval.name}</span>
              </div>
              <div className="member-email">{signedInText(approval)}</div>
            </div>
            <div className="request-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                aria-label={`Approve ${approval.name}…`}
                disabled={isDeclining}
                onClick={() => ask(approval)}
              >
                Approve…
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`It’s not me: ${approval.name}`}
                disabled={isDeclining}
                onClick={() => decline(approval)}
              >
                It’s not me
              </button>
            </div>
          </li>
        ))}
      </PlainList>
    </Card>
  );
}
