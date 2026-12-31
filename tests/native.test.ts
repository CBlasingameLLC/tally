// The Xcode project repeats a few things the web code also says. These catch
// them drifting apart, since nothing here can run Swift.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_NAME, APP_SCHEME, UNLOCK_NAME } from "../src/lib/brand";
import { FEELS } from "../src/lib/feel";
import { LINK_CARDS } from "../src/lib/linkCards";
import { iconName, PALETTES } from "../src/lib/palettes";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]).sort();

describe("the website's link previews", () => {
  it("have a picture for every kind of link", () => {
    const pictures = readdirSync(new URL("../public/cards", import.meta.url));
    expect(pictures.map((f) => f.replace(".png", "")).sort()).toEqual(Object.keys(LINK_CARDS).sort());
  });
});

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

  it("calls the app's screens only by names they answer to", () => {
    const hooks = all(read("src/features/native.ts"), /^ {4}(on\w+)\?: \(/gm);
    const swift = readdirSync(new URL("../native/ios/App/App", import.meta.url))
      .filter((f) => f.endsWith(".swift"))
      .map((f) => read(`native/ios/App/App/${f}`))
      .join("\n");
    expect(all(swift, /window\.(on\w+)\(/g)).toEqual(hooks);
  });

  it("lists exactly the stickers it ships", () => {
    const swift = read("native/ios/App/Messages/StickerPad.swift");
    const listed = all(swift, /^ {8}\("([\w-]+)", "/gm);
    const files = readdirSync(new URL("../native/ios/App/Messages/Stickers", import.meta.url));
    expect(files.map((f) => f.replace(".png", "")).sort()).toEqual(listed);
    // The purchase page shows the ones it unlocks.
    const locked = all(swift.match(/let pettiest[^]*?\n {4}\]/)![0], /^ {8}\("([\w-]+)", "/gm);
    const shown = readdirSync(new URL("../src/assets/stickers", import.meta.url));
    expect(shown.map((f) => f.replace(".webp", "")).sort()).toEqual(locked);
  });

  it("sells the same thing everywhere", () => {
    const config = read("native/ios/App/Config.xcconfig");
    const bundleId = all(config, /^APP_BUNDLE_ID = (.*)$/gm)[0];
    const product = all(config, /^UNLOCK_PRODUCT = (.*)$/gm)[0].replace("$(APP_BUNDLE_ID)", bundleId);
    const [forSale, ...others] = JSON.parse(read("native/ios/App/Unlock.storekit")).products;
    expect(others).toEqual([]);
    expect(forSale.productID).toBe(product);
    expect(forSale.localizations[0].displayName).toBe(UNLOCK_NAME);
    expect(read("native/ios/App/Messages/MessagesViewController.swift")).toContain(UNLOCK_NAME);
  });

  it("tells the alerts helper who's who in the terms it knows", () => {
    const brief = read("src/features/trips/brief.ts").match(/interface GroupBrief \{[^]*?\n\}/)![0];
    const swift = read("native/ios/App/Alerts/GroupNews.swift").match(/struct Group: Decodable \{[^]*?\n {4}\}/)![0];
    expect(all(swift, /let (\w+): /g)).toEqual(all(brief, /^ {2}(\w+)\??: /gm));
  });

  it("opens for the links the website makes", () => {
    expect(all(read("native/ios/App/Config.xcconfig"), /^APP_SCHEME = (.*)$/gm)).toEqual([APP_SCHEME]);
  });

  it("has a home screen icon for every palette", () => {
    const icons = PALETTES.flatMap((p) => iconName(p.id) ?? []).sort();
    const sets = readdirSync(new URL("../native/ios/App/App/Assets.xcassets", import.meta.url));
    const alternates = sets.filter((s) => s.startsWith("Icon")).map((s) => s.replace(".appiconset", ""));
    expect(alternates.sort()).toEqual(icons);
    const built = read("native/ios/App/App.xcodeproj/project.pbxproj").match(
      /ALTERNATE_APPICON_NAMES = "(.*)"/,
    )![1];
    expect(built.split(" ").sort()).toEqual(icons);
  });

  it("has the handshake in every palette for the widgets", () => {
    const sets = readdirSync(new URL("../native/ios/App/Widgets/Assets.xcassets", import.meta.url));
    const hands = sets.filter((s) => s.startsWith("hands-")).map((s) => s.slice(6, -9));
    expect(hands.sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  it("opens every place a widget points, and nothing else", () => {
    const allowed = read("src/features/native.ts").match(/\/\^\((unlock.*)\)\$\//)![1];
    const opens = (path: string) => path === "home" || new RegExp(`^(${allowed})$`).test(path);
    const views = read("native/ios/App/Widgets/Views.swift") + read("native/ios/App/Widgets/Widgets.swift");
    const fixed = all(views, /appLink\([^)]*"([^"]+)"\)/g);
    expect(new Set(fixed)).toEqual(new Set(["home", "scan", "deal/new"]));
    const board = JSON.parse(read("native/ios/App/Widgets/sample-board.json"));
    const rows = [...board.tabs, ...board.waiting, ...board.friends].map((r) => r.path);
    for (const path of [...fixed, ...rows]) expect(opens(path), path).toBe(true);
    // Where alerts from shared groups lead.
    for (const path of ["groups", "group/3"]) expect(opens(path), path).toBe(true);
    for (const path of ["settings", "deal/1?send=1", "open/x", "person/1/../../x"]) {
      expect(opens(path), path).toBe(false);
    }
  });

  it("knows how to buzz for everything, and has every sound", () => {
    const buzzes = [...new Set(Object.values(FEELS).filter((b) => b !== undefined))].sort();
    expect(all(read("native/ios/App/Shared/Buzz.swift"), /case "(\w+)":/g)).toEqual(buzzes);
    const files = readdirSync(new URL("../public/sounds", import.meta.url));
    const sounds = files.filter((f) => f.endsWith(".wav")).map((f) => f.replace(".wav", ""));
    expect(sounds.sort()).toEqual(Object.keys(FEELS).sort());
  });

  it("gives one support address on every page and in the App Store guide", () => {
    const [help] = all(read("public/support.html"), /mailto:([^"?]+)"/g);
    expect(help).toMatch(/^[^@\s]+@[^@\s]+\.\w+$/);
    expect(all(read("public/privacy.html"), /mailto:([^"?]+)"/g)).toEqual([help]);
    expect(read("docs/app-store.md")).toContain(help);
  });

  it("sends links from the app and from Messages to the same website", () => {
    const address = (file: string) => read(file).match(/^VITE_SHARE_URL=(.+)$/m)?.[1];
    const worker = read("wrangler.jsonc").match(/"name": "(.+)"/)?.[1];
    expect(address(".env.native")).toMatch(new RegExp(`^https://${worker}\\.[a-z0-9-]+\\.workers\\.dev$`));
    expect(address(".env.imessage")).toBe(address(".env.native"));
  });
});
