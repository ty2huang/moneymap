import { Code } from "@connectrpc/connect";
import { codeOf } from "@moneymap/client/cloud/calls";
import {
  isSameKey,
  type Linked,
  PersonsDevices,
  StorageFailed,
  type Unlinked,
} from "@moneymap/client/cloud/devices";
import { isMeOutdated } from "@moneymap/client/cloud/me";
import { tellHomeComputers } from "@moneymap/client/cloud/tellHomeComputers";
import type { GetMeResponse, Household, User } from "@moneymap/contract/cloud";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, use } from "react";
import version from "../../VERSION?raw";
import { toast } from "../ui/toast";
import { accessTokens, devices } from "./api";
import { deviceStore } from "./deviceStore";
import { knownServers } from "./knownServers";
import { thisDevice } from "./thisDevice";

// So that a new device's question comes up soon after someone signs in on it.
const LOOK_EVERY_MS = 15_000;
// While GetMe's answer is about another identity than this device's, because either can be out of date.
const LOOK_EVERY_MS_IF_OUTDATED = 1000;

export const devicesOf = (userId: string) =>
  new PersonsDevices({ api: devices, store: deviceStore, userId, ...thisDevice });

const devicesKey = (userId: string) => ["devices", userId];

export function useDevices(userId: string, me: GetMeResponse) {
  const queries = useQueryClient();
  const queryKey = devicesKey(userId);
  return useQuery({
    queryKey,
    async queryFn(): Promise<Linked | Unlinked> {
      const before = queries.getQueryData<Linked | Unlinked>(queryKey);
      try {
        const now = await devicesOf(userId).look();
        const newest = queries.getQueryData<GetMeResponse | null>(["me"]);
        if (newest && isMeOutdated(newest, now)) {
          // What was asked before then can be outdated too. After that, it may need longer than until the next look.
          const cancelRefetch = !before || !isMeOutdated(newest, before);
          // Not waited for, because until it's answered, the page has to know that it can't go by what it had.
          void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch });
        }
        return now;
      } catch (error) {
        if (codeOf(error) === Code.Unauthenticated) {
          void queries.invalidateQueries({ queryKey: ["me"] });
        }
        throw error;
      }
    },
    retry: (_, error) => !(error instanceof StorageFailed),
    retryDelay: 3000,
    // A page that comes back to the front asks at once.
    staleTime: 0,
    refetchInterval: ({ state: { data } }) =>
      data && isMeOutdated(me, data) ? LOOK_EVERY_MS_IF_OUTDATED : LOOK_EVERY_MS,
  });
}

export function useLookAtDevices(userId: string) {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: devicesKey(userId) });
}

interface OwnDevice {
  user: User;
  linked: Linked;
  households: Household[];
}

export const LinkedContext = createContext<OwnDevice | null>(null);

// Only for pages of someone on a linked device, which are all of them but the one that waits for that.
export function useLinked() {
  const context = use(LinkedContext);
  if (!context) throw new Error("This device isn't linked");
  return context;
}

// What went wrong, after what it means for the person.
export const problemOf = (error: Error, what: string) =>
  error instanceof StorageFailed
    ? `${what} This browser couldn’t keep a key. Leave the private window or free up some space, then try again.`
    : `${what} Check your connection and try again.`;

interface Change {
  save: (own: PersonsDevices) => Promise<unknown>;
  done?: ReactNode;
  onSaved?: () => void;
}

export function useDevicesChange() {
  const { user } = useLinked();
  const lookAgain = useLookAtDevices(user.id);
  const { mutate, isPending } = useMutation({
    mutationFn: ({ save }: Change) => save(devicesOf(user.id)),
    onSuccess(_, { done, onSaved }) {
      if (done) toast(done);
      onSaved?.();
    },
    onError: (error) => toast(problemOf(error, "That couldn’t be saved."), "error"),
    onSettled() {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAgain();
    },
  });
  return { change: mutate, isSaving: isPending };
}

// Also has the home computers of the person's other households hear of it, which otherwise happens when each is opened.
export function useRemoveDevice() {
  const { linked, households } = useLinked();
  const queries = useQueryClient();
  const { change, isSaving } = useDevicesChange();
  const remove = (deviceKey: Uint8Array, done: ReactNode, onSaved: () => void) =>
    change({
      async save(own) {
        const device = await own.remove(linked, deviceKey);
        if (isSameKey(deviceKey, linked.key.publicKey)) {
          // That ended the session. Only asking GetMe could leave the household open for as long as it can't be reached. But
          // someone can have signed in again on another page since, and that session isn't linked.
          queries.setQueryData<GetMeResponse | null>(["me"], (me) =>
            me && isMeOutdated(me, linked) ? me : null,
          );
          void queries.invalidateQueries({ queryKey: ["me"] });
          return;
        }
        const appVersion = version.trim();
        void tellHomeComputers(households, {
          device,
          accessTokens,
          servers: knownServers,
          appVersion,
        });
      },
      done,
      onSaved,
    });
  return { remove, isSaving };
}
