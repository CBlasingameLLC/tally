// The thin line between these screens and the Swift that hosts them
// (native/ios/App/Messages/MessagesViewController.swift). Swift knows nothing
// about money; it stores strings and hands bubbles to Messages.

import type { ChatEvent, ChatMemory, Snapshot } from "../lib/chat";

/** What's going on in Messages when this opens. */
export interface HostStart {
  /** The link inside the bubble that was tapped, or "" if none was. */
  selected: string;
  /** JSON the app left behind, absent if it's never been opened. */
  snapshot?: string;
  memory?: string;
  /** Events the app hasn't picked up yet, oldest first, as JSON. */
  waiting: string[];
  /** Stands for whoever else is in the chat; stable on this phone. */
  chat: string;
  group: boolean;
}

export interface Bubble {
  /** Carries the message. Opens the web version on a Mac. */
  url: string;
  /** PNG, base64. */
  image: string;
  caption: string;
  subcaption: string;
  /** What the bubble shrinks to once it's been answered. */
  summary: string;
  /** Replace the tapped bubble instead of adding a new one. */
  reply: boolean;
  /** Recorded only if the person really presses send. */
  events: ChatEvent[];
}

interface Calls {
  load: { args: undefined; returns: HostStart };
  /** Put a bubble in the text field. They press send. */
  send: { args: Omit<Bubble, "events"> & { events: string[] }; returns: void };
  /** Put words in the text field. */
  insertText: { args: { text: string }; returns: void };
  enqueue: { args: { events: string[] }; returns: void };
  remember: { args: { memory: string }; returns: void };
  /** A tap you feel; the names are in lib/feel.ts. */
  buzz: { args: { kind: string }; returns: void };
  expand: { args: undefined; returns: void };
  collapse: { args: undefined; returns: void };
}

declare global {
  interface Window {
    webkit?: { messageHandlers?: { host?: { postMessage(body: unknown): Promise<unknown> } } };
    /** Called by Swift when a bubble is tapped or the chat comes back. */
    onHost?: (now: HostStart) => void;
    /** Called by Swift when the bubble in the text field really gets sent. */
    onSent?: () => void;
  }
}

async function call<K extends keyof Calls>(
  method: K,
  args?: Calls[K]["args"],
): Promise<Calls[K]["returns"]> {
  const host = window.webkit?.messageHandlers?.host;
  if (!host) throw new Error("Not running inside Messages");
  return (await host.postMessage({ method, ...args })) as Calls[K]["returns"];
}

const strings = (events: ChatEvent[]) => events.map((e) => JSON.stringify(e));

export const host = {
  load: () => call("load"),
  send: ({ events, ...bubble }: Bubble) => call("send", { ...bubble, events: strings(events) }),
  insertText: (text: string) => call("insertText", { text }),
  enqueue: (events: ChatEvent[]) => call("enqueue", { events: strings(events) }),
  remember: (memory: ChatMemory) => call("remember", { memory: JSON.stringify(memory) }),
  buzz: (kind: string) => call("buzz", { kind }),
  expand: () => call("expand"),
  collapse: () => call("collapse"),
};

export function parse<T>(json: string | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

export type { ChatEvent, ChatMemory, Snapshot };
