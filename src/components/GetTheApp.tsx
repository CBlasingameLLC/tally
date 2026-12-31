import type { Settings } from "../db/models";
import { updateSettings } from "../features/settings";
import { APP_NAME } from "../lib/brand";
import { isNativePlatform, visitorDevice } from "../lib/platform";
import { appStorePage } from "../lib/shareLink";
import { Icon } from "./Icon";

const MONTH = 30 * 86_400_000;

/** Whether to bring up the app now: only on an iPhone, only after they've done
 *  what they came for, and not again for a month after a "not now". */
export function askAboutTheApp(settings: Settings): boolean {
  return (
    appStorePage() !== undefined &&
    !isNativePlatform() &&
    visitorDevice() === "iphone" &&
    Date.now() - (settings.appNotNowAt ?? 0) > MONTH
  );
}

const REASONS = [
  "Answer right inside Messages",
  "Your tab on your Home Screen",
  "Free, no account",
];

/** For someone who just answered on the website from an iPhone. */
export function GetTheApp({ onClose }: { onClose: () => void }) {
  return (
    <div className="stack">
      <ul className="reasons">
        {REASONS.map((reason) => (
          <li key={reason}>
            <Icon name="check" size={20} />
            {reason}
          </li>
        ))}
      </ul>
      <p className="hint">
        Once you have {APP_NAME}, tap your friend's link again and open it there.
      </p>
      <a className="btn primary block link-btn" href={appStorePage()} onClick={onClose}>
        Get it on the App Store
      </a>
      <button
        className="btn block"
        onClick={() => {
          void updateSettings({ appNotNowAt: Date.now() });
          onClose();
        }}
      >
        Not now
      </button>
    </div>
  );
}
