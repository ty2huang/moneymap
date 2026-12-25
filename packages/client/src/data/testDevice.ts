import type { Device } from "./client";

export class TestDevice implements Device {
  sleepsInBack = false;
  #isInFront = true;
  #wakes = new Set<() => void>();

  isInFront = () => this.#isInFront;
  watch({ wake }: Parameters<Device["watch"]>[0]) {
    this.#wakes.add(wake);
    return () => void this.#wakes.delete(wake);
  }
  move(to: "front" | "back") {
    this.#isInFront = to === "front";
    for (const wake of this.#wakes) wake();
  }
}
