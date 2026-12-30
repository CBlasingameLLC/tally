// What a message looks like in the chat: a picture, a caption, and one line
// under it. Both people see the same picture, so it's always on neutral lime,
// never "my" blue or "their" orange.

import handsSvg from "../assets/hands.svg?raw";
import { describeExtras } from "../lib/deal";
import { formatMoneyBrief } from "../lib/format";
import { splitTotalCents } from "../lib/split";
import type { ShareMessage } from "../lib/messages";

export interface BubbleWords {
  /** Small line at the top of the picture. */
  over: string;
  /** The big word or number. */
  big: string;
  caption: string;
  subcaption: string;
  summary: string;
}

export function bubbleWords(message: ShareMessage, pickedNames = ""): BubbleWords {
  const { name } = message.from;
  switch (message.kind) {
    case "deal": {
      const amount = formatMoneyBrief(message.terms.amountCents, message.terms.currency);
      const what = message.terms.description ? ` for ${message.terms.description}` : "";
      const extras = describeExtras(message.terms).join(", ");
      if (message.action === "accept") {
        return {
          over: `${amount}${what}`,
          big: "Deal!",
          caption: `${name} shook on ${amount}${what}`,
          subcaption: "Tap to put it on your tab",
          summary: `Deal: ${amount}${what}`,
        };
      }
      if (message.action === "decline") {
        return {
          over: `${amount}${what}`,
          big: "No deal",
          caption: `${name} walked away`,
          subcaption: "Nothing goes on either tab",
          summary: `No deal on ${amount}${what}`,
        };
      }
      const over =
        message.round > 1
          ? `${name} countered`
          : message.senderLends
            ? `${name} can spot you`
            : `${name} wants to borrow`;
      return {
        over,
        big: amount,
        caption: `${over} ${amount}${message.round > 1 ? "" : what}`.replace("countered $", "countered: $"),
        subcaption: `${extras[0].toUpperCase()}${extras.slice(1)}. Tap to answer.`,
        summary: `${over} ${amount}`,
      };
    }
    case "payment": {
      const amount = formatMoneyBrief(message.amountCents, message.currency);
      const what = message.description ? ` for ${message.description}` : "";
      if (message.action === "sent") {
        return {
          over: `${name} sent`,
          big: amount,
          caption: `${name} sent ${amount}${what}`,
          subcaption: "Tap to say you got it",
          summary: `${name} sent ${amount}`,
        };
      }
      return message.action === "received"
        ? {
            over: `${name} got`,
            big: amount,
            caption: `${name} got your ${amount}`,
            subcaption: "Tap to take it off your tab",
            summary: `${name} got ${amount}`,
          }
        : {
            over: "Not there yet",
            big: amount,
            caption: `${name} doesn't see the ${amount} yet`,
            subcaption: "Check that it went through",
            summary: `Still waiting on ${amount}`,
          };
    }
    case "close":
      return {
        over: message.description ?? "Our tab",
        big: message.status === "forgiven" ? "Forgiven" : "All even",
        caption: `${name} ${message.status === "forgiven" ? "forgave it" : "called it even"}`,
        subcaption: "Tap to clear it from your tab",
        summary: message.status === "forgiven" ? "Forgiven" : "All even",
      };
    case "split":
      return {
        over: message.title,
        big: formatMoneyBrief(splitTotalCents(message), message.currency),
        caption: `What'd you have at ${message.title}?`,
        subcaption: "Tap to pick yours",
        summary: message.title,
      };
    case "picks":
      return {
        over: `${name} had`,
        big: `${message.itemIds.length} thing${message.itemIds.length === 1 ? "" : "s"}`,
        caption: pickedNames ? `${name} had ${pickedNames}` : `${name} picked`,
        subcaption: "Tap to add it to the receipt",
        summary: `${name} picked`,
      };
  }
}

const WIDTH = 900;
const HEIGHT = 600;

function loadHands(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Couldn't draw the handshake"));
    // Sized explicitly: Safari won't draw an SVG that has only a viewBox.
    const sized = handsSvg.replace("<svg ", '<svg width="780" height="600" ');
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  });
}

/** Shrink the type until the words fit. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  maxWidth: number,
): void {
  for (let s = size; s > 24; s -= 4) {
    ctx.font = `${weight} ${s}px Rubik, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) return;
  }
}

/** Draws the picture and returns it as base64 PNG. */
export async function drawBubble(words: Pick<BubbleWords, "over" | "big">): Promise<string> {
  await Promise.all([
    document.fonts.load("900 100px Rubik"),
    document.fonts.load("700 40px Rubik"),
  ]);
  const hands = await loadHands();
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#d9f24b";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.drawImage(hands, WIDTH - 364, HEIGHT - 262, 333, 256);
  ctx.fillStyle = "#141a3a";
  ctx.textBaseline = "alphabetic";
  // Messages stamps the app's icon over the top left corner, so start below it.
  fitText(ctx, words.over, 700, 58, WIDTH - 120);
  ctx.fillText(words.over, 60, 146);
  fitText(ctx, words.big, 900, 200, WIDTH - 120);
  ctx.fillText(words.big, 52, 322);
  return canvas.toDataURL("image/png").split(",")[1];
}
