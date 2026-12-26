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
import { useMutation, useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { APP_VERSION } from "../device/build";
import { queries } from "../device/queries";
import { thisDevice } from "../device/thisDevice";
import { toast } from "../ui/toast";
import { accessTokens, devices, sessionEnded } from "./api";
import { deviceStore } from "./deviceStore";
import { knownServers } from "./knownServers";
import { untilSignedOut } from "./session";

// So that a new device's question comes up soon after someone signs in on it.
const LOOK_EVERY_MS = 15_000;
// While GetMe's answer is about another identity than this device's, because either can be out of date.
const LOOK_EVERY_MS_IF_OUTDATED = 1000;

export const devicesOf = (userId: string) =>
  new PersonsDevices({ api: devices, store: deviceStore, userId, ...thisDevice });

const devicesKey = (userId: string) => ["devices", userId];

export const lookAtMe = () => queries.invalidateQueries({ queryKey: ["me"] });
export const lookAtDevices = (userId: string) =>
  queries.invalidateQueries({ queryKey: devicesKey(userId) });

export function useDevices(userId: string, me: GetMeResponse) {
  const queryKey = devicesKey(userId);
  return useQuery({
    queryKey,
    async queryFn(): Promise<Linked | Unlinked> {
      const before = queries.getQueryData<Linked | Unlinked>(queryKey);
      try {
        const now = await devicesOf(userId).look();
        const newest = queries.getQueryData<GetMeResponse>(["me"]);
        if (newest && isMeOutdated(newest, now)) {
          // What was asked before then can be outdated too. After that, it may need longer than until the next look.
          const cancelRefetch = !before || !isMeOutdated(newest, before);
          // Not waited for, because until it's answered, the app has to know that it can't go by what it had.
          void queries.invalidateQueries({ queryKey: ["me"] }, { cancelRefetch });
        }
        return now;
      } catch (error) {
        if (codeOf(error) === Code.Unauthenticated) void lookAtMe();
        throw error;
      }
    },
    retry: (_, error) => !(error instanceof StorageFailed),
    retryDelay: 3000,
    // An app that comes back to the front asks at once.
    staleTime: 0,
    refetchInterval: ({ state: { data } }) =>
      data && isMeOutdated(me, data) ? LOOK_EVERY_MS_IF_OUTDATED : LOOK_EVERY_MS,
  });
}

interface OwnDevice {
  user: User;
  linked: Linked;
  households: readonly Household[];
  waitingFor: readonly Household[];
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
    ? `${what} This phone couldn’t keep a key. Free up some space, or restart it, then try again.`
    : `${what} Check your connection and try again.`;

interface Change {
  save: (own: PersonsDevices) => Promise<unknown>;
  done?: string;
  onSaved?: () => void;
}

export function useDevicesChange() {
  const { user } = useLinked();
  const { mutate, isPending } = useMutation({
    mutationFn: ({ save }: Change) => save(devicesOf(user.id)),
    onMutate: untilSignedOut,
    onSuccess(_, { done, onSaved }, isSignedIn) {
      if (!isSignedIn()) return;
      if (done) toast(done);
      onSaved?.();
    },
    onError: (error, _, isSignedIn) =>
      isSignedIn?.() && toast(problemOf(error, "That couldn’t be saved."), "bad"),
    onSettled(_, _error, _change, isSignedIn) {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      if (isSignedIn?.()) void lookAtDevices(user.id);
    },
  });
  return { change: mutate, isSaving: isPending };
}

// Also has the home computers of the person's other households hear of it, which otherwise happens when each is opened.
export function useRemoveDevice() {
  const { linked, households } = useLinked();
  const { change } = useDevicesChange();
  return (deviceKey: Uint8Array, done: string) =>
    change({
      async save(own) {
        const isSignedIn = untilSignedOut();
        const device = await own.remove(linked, deviceKey);
        if (isSameKey(deviceKey, linked.key.publicKey)) {
          if (isSignedIn()) {
            sessionEnded();
            toast(done);
          }
          return;
        }
        void tellHomeComputers(households, {
          device,
          accessTokens,
          servers: knownServers,
          appVersion: APP_VERSION,
        });
      },
      done,
    });
}
