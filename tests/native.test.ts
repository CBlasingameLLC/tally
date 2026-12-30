// The Xcode project repeats a few things the web code also says. These catch
// them drifting apart, since nothing here can run Swift.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "../src/lib/brand";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]).sort();

describe("the iPhone project", () => {
  it("goes by the app's name", () => {
    expect(all(read("native/ios/App/Config.xcconfig"), /^APP_DISPLAY_NAME = (.*)$/gm)).toEqual([
      APP_NAME,
    ]);
    expect(JSON.parse(read("native/capacitor.config.json")).appName).toBe(APP_NAME);
  });

  it("answers every call the app makes to the phone", () => {
    const calls = read("src/features/native.ts").match(/interface PhoneCalls \{[^]*?\n\}/)![0];
    const asked = all(calls, /^ {2}(\w+)\(.*\): Promise</gm);
    const answered = all(
      read("native/ios/App/App/PhonePlugin.swift"),
      /CAPPluginMethod\(#selector\((\w+)\(_:\)\)\)/g,
    );
    expect(answered).toEqual(asked);
  });

  it("answers every call the iMessage screens make", () => {
    const calls = read("src/imessage/host.ts").match(/interface Calls \{[^]*?\n\}/)![0];
    const asked = all(calls, /^ {2}(\w+): \{ args/gm);
    expect(asked.length).toBeGreaterThan(4);
    expect(all(read("native/ios/App/Messages/MessagesViewController.swift"), /case "(\w+)":/g)).toEqual(
      asked,
    );
  });

  it("calls the iMessage screens only by names they answer to", () => {
    const hooks = all(read("src/imessage/host.ts"), /^ {4}(on\w+)\?: \(/gm);
    const called = all(
      read("native/ios/App/Messages/MessagesViewController.swift"),
      /window\.(on\w+)\(/g,
    );
    expect(called).toEqual(hooks);
  });

  it("lists exactly the stickers it ships", () => {
    const listed = all(read("native/ios/App/Messages/StickerPad.swift"), /^ {8}\("([\w-]+)", "/gm);
    const files = readdirSync(new URL("../native/ios/App/Messages/Stickers", import.meta.url));
    expect(files.map((f) => f.replace(".png", "")).sort()).toEqual(listed);
  });
});
