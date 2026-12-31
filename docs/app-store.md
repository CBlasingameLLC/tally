# Putting Spitshake on the App Store

Every field in App Store Connect, with the text to paste. Checked against Apple's
help pages on December 30, 2026.

## 1. Identifiers

| What | Value | Where it's set |
| --- | --- | --- |
| Team ID | Yours, 10 characters | developer.apple.com > Account > Membership details |
| App ID | `com.cblasingame.spitshake` | `APP_BUNDLE_ID` in `native/ios/App/Config.xcconfig` |
| iMessage extension ID | `com.cblasingame.spitshake.messages` | Follows the app ID |
| Widgets extension ID | `com.cblasingame.spitshake.widgets` | Follows the app ID |
| Alerts extension ID | `com.cblasingame.spitshake.alerts` | Follows the app ID |
| App Group | `group.com.cblasingame.spitshake` | Follows the app ID |
| iCloud container | `iCloud.com.cblasingame.spitshake` | Follows the app ID. Can't be renamed or deleted once made |
| In-app purchase ID | `com.cblasingame.spitshake.fullshake` | `UNLOCK_PRODUCT` in the same file, and `Unlock.storekit` |
| SKU | `SPITSHAKE-IOS-001` | Only you see it |
| Link scheme | `spitshake` | `APP_SCHEME` in the same file |
| Version, build | `1.0`, `1` | `MARKETING_VERSION`, `CURRENT_PROJECT_VERSION` |
| Apple ID (a number) | Given to you | App Store Connect, once the app exists |

The bundle ID, SKU and purchase ID can't change after the first upload. To change
the prefix before then, edit `APP_BUNDLE_ID`, `Unlock.storekit` and
`native/capacitor.config.json` (`npm test` fails until they match).

**Capabilities to turn on**

| App ID | App Groups | iCloud | Push Notifications | In-App Purchase |
| --- | --- | --- | --- | --- |
| `com.cblasingame.spitshake` | Yes, `group.com.cblasingame.spitshake` | Yes, with CloudKit, `iCloud.com.cblasingame.spitshake` | Yes | Yes (always on) |
| `com.cblasingame.spitshake.messages` | Yes, the same group | No | No | Not needed |
| `com.cblasingame.spitshake.widgets` | Yes, the same group | No | No | Not needed |
| `com.cblasingame.spitshake.alerts` | Yes, the same group | Yes, with CloudKit, the same container | No | Not needed |

iCloud and Push Notifications are for friends who connect and the groups they share.
Nothing else, and no Associated Domains.

## 2. Register the identifiers

You need the Account Holder or Admin role. Everything here is under
[Identifiers](https://developer.apple.com/account/resources/identifiers/list), at
developer.apple.com > Account > Certificates, Identifiers & Profiles.

Xcode can register these by itself when you pick a team. If the list already shows
one (Xcode names them like `XC com cblasingame spitshake`), open it instead of
making it again.

**The App Group first**, so there's something to connect the others to:

1. Click **+**, choose **App Groups**, Continue.
2. Description `Spitshake shared`. Identifier `group.com.cblasingame.spitshake`.
3. Continue, Register.

**The iCloud container:** the same way, with **iCloud Containers**, description
`Spitshake inboxes` and identifier `iCloud.com.cblasingame.spitshake`.

**The app:**

1. Click **+**, choose **App IDs**, Continue. Choose **App**, Continue.
2. Description `Spitshake`. Bundle ID **Explicit**, `com.cblasingame.spitshake`.
3. Tick **App Groups**, **iCloud** (with **Include CloudKit support**) and **Push
   Notifications**. Leave everything else alone. In-App Purchase is already on.
4. Continue, Register.
5. Open it from the list. Next to App Groups, click **Configure** (or Edit), tick
   `group.com.cblasingame.spitshake`, and Continue. Next to iCloud, do the same with
   `iCloud.com.cblasingame.spitshake`. Save.

Push Notifications doesn't need a certificate. iCloud sends the alerts.

**The iMessage extension:** the same five steps with description
`Spitshake Messages` and bundle ID `com.cblasingame.spitshake.messages`. Tick App
Groups only. Same group.

**The widgets:** the same again with description `Spitshake Widgets` and bundle ID
`com.cblasingame.spitshake.widgets`. App Groups only, same group.

**The alerts:** once more with description `Spitshake Alerts` and bundle ID
`com.cblasingame.spitshake.alerts`. This one takes App Groups **and** iCloud (with
CloudKit support): same group, same container. No Push Notifications. It fills in
what an alert from a shared group says before you see it.

**Already registered the app?** Xcode adds the new pieces by itself. In Signing &
Capabilities for **App**, look under iCloud: the container should be ticked. If it's
red, click the refresh arrow under the list, then Try Again.

**Then on your iPhone:**

1. Put your Team ID in `native/ios/App/Local.xcconfig`, as one line:
   `DEVELOPMENT_TEAM = ` and the 10 characters. It signs all four pieces, and git
   ignores the file, so new code never undoes it.
2. `npm --prefix native run sync`, then `npm --prefix native run open`. Click the
   blue App project, then Signing & Capabilities. **App**, **MessagesExtension**,
   **Widgets** and **Alerts** should each show your team and the bundle IDs above.
   If there's a red error, click Try Again.
3. Plug in the iPhone, unlock it, tap Trust, and choose it at the top of Xcode.
4. Turn on Developer Mode on the iPhone: Settings > Privacy & Security > Developer
   Mode. It restarts. The switch appears once Xcode has seen the phone.
5. Press Run.

## 3. Before you can sell

The first three are for your whole developer account. If your other apps already
did them, skip ahead.

1. **Paid Apps Agreement.** App Store Connect > Business > Agreements. The Account
   Holder accepts it, then adds a bank account and tax forms. The purchase doesn't
   load, even in testing, until this says Active.
2. **Small Business Program.** Enroll at
   <https://developer.apple.com/app-store/small-business-program/>. Apple's cut
   drops from 30% to 15%: about $4.24 of each $4.99 instead of $3.49.
3. **EU trader status.** App Store Connect asks once per account. Selling in the
   U.S. only keeps your address, phone and email off EU product pages, but you
   still have to answer. It's a legal call that Apple leaves to you.
4. **The website, on Cloudflare (free).** Done: it's a Worker named `app` that
   serves `main` at <https://app.spitshake.workers.dev>. Links to friends, the
   privacy policy and the help page live there. Vercel's free plan is for
   non-commercial use only, and an app that sells something is commercial.
   - `wrangler.jsonc` tells Cloudflare to serve `dist` and nothing else. Without
     it, Cloudflare tries to set up Vite itself and fails on version 5.
   - The address is in `.env.native` and `.env.imessage`. Run
     `npm --prefix native run sync` after changing it.
   - The address can't change after release without breaking links already sent.
   - Keep tabs in the web version? They stay with the old address. Export a backup
     there and restore it in the app before turning Vercel off.

## 4. Create the app

App Store Connect > Apps > + > New App.

| Field | Value |
| --- | --- |
| Platforms | iOS |
| Name | `Spitshake: IOUs & Bill Split` |
| Primary language | English (U.S.) |
| Bundle ID | `com.cblasingame.spitshake` |
| SKU | `SPITSHAKE-IOS-001` |
| User access | Full Access |

The name has to be unused on the App Store, and only this form can tell you. If
it's taken, try `Spitshake - Tabs With Friends` or `Spitshake: Split & Settle`.
The name under the icon stays "Spitshake" either way.

## 5. App information

| Field | Limit | Value |
| --- | --- | --- |
| Subtitle | 30 | `Haggle, split bills, settle up` |
| Primary category | | Finance |
| Secondary category | | Social Networking |
| Content rights | | **Yes, it has third-party content, and I have the rights** |
| License agreement | | Apple's standard EULA |
| Digital goods and services | | If it asks: Yes, and only through Apple In-App Purchase |
| Privacy policy URL | | `https://app.spitshake.workers.dev/privacy.html` |

Content rights is a yes because the art builds on Twemoji (CC BY 4.0, credited in
Settings > About) and the sounds are public domain recordings.

### Age rating

Answer **No** or **None** to everything except:

| Question | Answer | Why |
| --- | --- | --- |
| Messaging and chat | Yes | Offers and nudges go back and forth between two friends. It doesn't raise the rating |
| Profanity or crude humor | Infrequent | The sarcastic stickers. This makes it 9+ |

Expected rating: **9+** in most countries. "None" for crude humor would make it 4+
and is defensible, since nothing swears, but a reviewer who disagrees sends it back.

The ones people get wrong here:

- **User-generated content: No.** Apple means content broadly distributed to other
  users. Everything here goes to one friend, or a group of them, who said yes first.
- **Social media: No.** No feed.
- **Gambling, simulated gambling, contests: No.** Haggling isn't a bet.
- **Unrestricted web access: No.** Links open in Safari.
- **Shared location, dating and relationships: No.** New in November 2026, and
  required.
- **Advertising: No.**

## 6. App privacy

App Privacy > Get Started > **No, we do not collect data from this app** > Publish.

Why that's true: Apple counts data as collected when it's sent off the phone in a
way you or a partner can read. Nothing here is. The exchange rate request carries
two currency codes and is only made when someone taps for it. What friends send each
other goes through Apple's Messages, or through their own iCloud once they connect.
You can't open other people's iCloud, and Apple says you don't answer for what Apple
itself collects.

## 7. Pricing and availability

| Field | Value |
| --- | --- |
| Price | $0.00 (free) |
| Availability | United States only |
| Pre-order | No |
| iPhone and iPad apps on Mac | Off for 1.0: nobody has tried it there |
| Apple Vision Pro | Off for 1.0 |

Venmo, Cash App and Zelle are American, and the app is only in English. More
countries are one click later.

## 8. The Full Shake

Monetization > In-App Purchases > +.

| Field | Limit | Value |
| --- | --- | --- |
| Type | | Non-Consumable |
| Reference name | 64 | `The Full Shake` |
| Product ID | 100 | `com.cblasingame.spitshake.fullshake` |
| Availability | | Same as the app |
| Price | | $4.99 (United States as the base) |
| Family Sharing | | On. **It can't be turned off again** |
| Tax category | | Match to parent app |
| Display name | 30 | `The Full Shake` |
| Description | 45 | `Colors, icons, petty stickers, hall of fame` |
| Review screenshot | | [`app-store/purchase-review.png`](app-store/purchase-review.png) |
| Image for promotion | | Leave empty |

Review notes:

```text
A one-time, non-consumable purchase. To find it: open the app, tap the settings button at the top right of the home screen, then "The Full Shake".

It unlocks four extra color sets with matching app icons, eight extra iMessage stickers, a balance chart and a "hall of fame" on the All-time stats screen. "Restore purchase" is on the same screen. Every core feature is free without it.
```

The first purchase has to be sent to review **together with** version 1.0: open
it, click Add for Review, and choose the 1.0 version.

## 9. The version page

### Screenshots

In [`app-store/iphone/`](app-store/iphone), 1320 × 2868, in order. Drag all seven
into the iPhone slot. Apple scales them for smaller phones. If a slot insists on
the medium size, this makes a copy:

```bash
mkdir -p ~/Desktop/medium && sips -z 2622 1206 docs/app-store/iphone/*.png --out ~/Desktop/medium
```

The iMessage App section, further down the same page, takes the ones in
[`app-store/imessage/`](app-store/imessage).

The names and amounts in them are made up.

### Promotional text (170, editable any time)

```text
Spot a friend, haggle over the terms, and shake on it. Split receipts by who had what, nudge without being weird, and settle up. Free, private, and no account to make.
```

### Description (4,000)

```text
Money between friends gets weird. Spitshake makes it a handshake.

Keep a tab with each friend. Make an offer, let them counter, and shake on it. Nothing counts until you both agree. When someone pays up, it clears on both phones.

HAGGLE OVER IT
• Offer $60 for the tickets. They come back with $50 and a week of dishes. You decide.
• Every round is kept, so nobody "remembers it differently."
• Throw in favors that aren't money at all. Taking out the trash is currency here.

STRAIGHT TO THEIR APP
• Connect with a friend once, and offers, payments and nudges skip the links.
• They get an alert that says what it's about, like "Added you to Tacos: $20."
• It goes through iCloud, between the two of you. You can disconnect or block anyone.

SPLIT THE RECEIPT
• Scan it, and your phone reads the prices.
• Tap who had what, or send a link and let friends claim their own.
• Tax and tip are shared by what each person ordered.

IN YOUR MESSAGES
• Send offers, counters and payments as bubbles, right in the chat.
• 22 free stickers, from "Got you" to considerably pettier.

ON YOUR HOME SCREEN
• Widgets for the whole tab, one friend, or whatever's waiting on you.
• One tap from the Lock Screen to scanning a receipt.
• Amounts stay off the Lock Screen unless you say so.

ONE GROUP FOR THE WHOLE TRIP
• Share a group and everyone adds what they covered: Ubers, meals, the Airbnb.
• It reads like a group chat, with your part worked out under every expense.
• When it's over, it says who pays whom, in as few payments as possible.

FOR ROOMMATES
• Rent and shared subscriptions can put themselves on the tab each month.
• Reminders arrive even when the app is closed.

ASK NICELY, OR DON'T
• Nudges come sweet, silly, or straight.
• Shortcuts open Venmo, Cash App or Messages, or copy a Zelle contact.
• Feeling generous? Forgive the whole thing.

PRIVATE BY DESIGN
• No account, no ads, no tracking.
• Your tabs stay on your phone. Friends only get what you send them.
• Friends without the app can answer from a link in their browser.

FREE, WITH ONE EXTRA
Everything above is free. The Full Shake is an optional one-time purchase that adds four more color sets with matching app icons, eight more stickers, a chart of your balance over time, and a hall of fame. No subscription.

Spitshake is a shared notebook, not a lender or a payment service. It never moves money, and it never asks for a bank account or card number. Interest and payment plans are estimates you set yourselves.
```

### Keywords (100 bytes)

```text
owe,tab,debt,lend,borrow,loan,tracker,roommate,rent,receipt,trip,group,expense,favor,payback,tip
```

Words already in the name and subtitle count without repeating them, and other
apps' names aren't allowed.

### The rest

| Field | Value |
| --- | --- |
| Support URL | `https://app.spitshake.workers.dev/support.html` |
| Marketing URL | `https://app.spitshake.workers.dev`, or empty |
| Version | `1.0` |
| Copyright | `2026 ` and your legal name, as Membership details shows it. The developer account is an individual one, so that name is also the seller on the App Store |
| Routing app coverage file | Empty |
| Game Center, App Clip | Off |
| What's New | Not shown for a first version |
| Release | **Manually release this version** |

Apple says the support page must lead to real contact information. Ours gives
`spitshake@outlook.com`, and so does the privacy policy. It's an Outlook alias, so
pick it in the From field when you answer, or the reply shows your main address.

### App review information

- **Sign-in required:** off.
- **Contact:** your name, `spitshake@outlook.com`, and your phone number starting
  with `+1`. Only Apple sees these.
- **Notes:**

```text
Spitshake is a shared notebook for informal debts between friends. It is not a lender, a loan marketplace, or a payment service. It does not offer, broker or fund loans, does not move money, and does not collect bank or card details. Two friends type in what they already agreed between themselves.

An optional interest field exists for friends who want one. It is off by default and capped at 36% a year. A disclaimer appears on first launch and wherever interest is shown.

NO ACCOUNT NEEDED. Everything is stored on the device. We run no server. Two friends can choose to connect, and then what they send each other goes through their own iCloud (CloudKit sharing).

TO TRY IT ON ONE DEVICE
1. Open the app and tap "Got it".
2. Tap "New offer", add a friend by name, enter an amount, and send it. The share sheet shows the message that carries the offer as a link.
3. To see the other side, open that link in Safari on another device or computer. No app is needed there.
4. "Split a bill" lets you scan or type a receipt and assign items to people.

CONNECTING TWO FRIENDS (OPTIONAL)
This takes two iPhones signed in to different iCloud accounts, with iOS 18 or later on the one that starts. Add a friend by name, open their page, tap "Invite", and open the link on the second phone. From then on offers and payments arrive in the app with a notification. An invite works for one person, once. Nothing a friend sends changes the other person's tab until they accept it. There is no public content and no way to find strangers.

SHARED GROUPS (OPTIONAL)
Someone can share a group (a trip, a household) with friends they are connected to. It also goes through their own iCloud. Only the person who started it can let anyone in, each person has to accept, and anyone can leave. There is no way to find or join a group without being asked by a friend. Sharing one needs iOS 18 or later. Joining works on iOS 16.

BLOCK AND REPORT
Open a connected friend's page and tap "Connected" for Disconnect, Block and Report. Reports go to our support address.

IMESSAGE
Open the app once, then in Messages open a chat, tap +, and choose Spitshake.

WIDGETS
Open the app once first, then add them from the Home Screen or Lock Screen gallery. Until there is a debt or an offer, they say so.

PAYMENT SHORTCUTS
Buttons on a debt open Venmo, Cash App or Messages. The payment happens in those apps. Spitshake cannot see whether it went through, so the person who is owed confirms it by hand.

IN-APP PURCHASE
"The Full Shake" is a one-time purchase of cosmetic extras and statistics. It is under the settings button at the top right of the home screen, with "Restore purchase" on the same screen.
```

- **Attachment:** optional. A 30-second screen recording of an offer going back
  and forth in Messages saves the reviewer some guessing.

## 10. Turn on iCloud for everyone

iCloud keeps two copies of an app's setup. Running from Xcode uses the development
one. TestFlight and the App Store use the other, which stays empty until you copy
the setup over. Until then connecting fails there with "iCloud didn't go for that."

One iPhone is enough for this part. It needs iOS 18 or later, to be signed in to
iCloud, and to be running the app from Xcode.

1. Add a friend by name, open their page and tap **Invite**. When the sheet with the
   message comes up, close it. Nobody has to get the invite: making it is what teaches
   iCloud the first kind of message.
2. Start a group with that friend in it, tap **Share this group**, then **Share it**.
   Add one expense and leave the group open for ten seconds. That's the other two kinds.
3. Sign in to the [CloudKit Console](https://icloud.developer.apple.com), open
   **CloudKit Database**, and choose `iCloud.com.cblasingame.spitshake` at the top.
   Under Schema, on the left, click **Record Types**. Don't deploy until all four of
   these are there:

   | Record type | Fields |
   | --- | --- |
   | `Letter` | `code`, `line` |
   | `Entry` | `code`, `line`, `lines` |
   | `Fact` | `code` |
   | `cloudkit.share` | iCloud's own |

   The fields are all Strings. If one of the first three is missing, do step 1 or 2
   again, or add it there by hand. `cloudkit.share` can't be added by hand. iCloud makes
   it when an app shares something, and without it nobody can connect in TestFlight. If
   steps 1 and 2 didn't bring it up, run the app from Xcode on a second phone or a
   Simulator signed in to another Apple Account, open the invite there, and tap
   **Connect**.
4. On the left, choose **Deploy Schema Changes**, look over the list, and click
   **Deploy**.

It copies the setup, never anyone's messages. What's been deployed can be added to
later but not taken away.

The two copies can't reach each other. Your phone needs the TestFlight version too
before it can connect with a friend who has that one. Friends you invited and groups
you shared while running from Xcode don't carry over, so invite and share again there.

If connecting still fails in TestFlight with "iCloud didn't go for that," look at the
Console's Production copy: all four should be there too. Deploy again even if it says
there's nothing new.

## 11. Upload a build

1. `npm --prefix native run sync`, then `npm --prefix native run open`.
2. At the top of Xcode, choose the App scheme and **Any iOS Device (arm64)**.
3. Product > Archive.
4. In the window that opens: Distribute App > App Store Connect > Distribute.
5. It shows up in TestFlight after processing. Every later upload needs a higher
   `CURRENT_PROJECT_VERSION`.

It won't ask about encryption: the app declares that it uses none beyond what's
built into iOS.

## 12. Try it before Apple does

Do step 10 first. A friend who gets the app earlier can use everything except
connecting and shared groups.

1. In App Store Connect, open **Users and Access** and click **+**. Add the friend with
   the **Marketing** role and access to Spitshake only. They have to accept the email
   before the next step. An individual account can do this too.
2. **Apps** > Spitshake > **TestFlight**. Click **+** next to **Internal Testing**, name
   the group, and turn on automatic distribution.
3. In the group, click **Invite Testers** and add yourself and the friend. Both of you
   accept in the TestFlight app. Internal testers don't wait for App Review.
4. Before you install it over the copy from Xcode: Settings > **Export backup**.

For a friend who shouldn't be in your App Store Connect at all, use **External Testing**
instead. It takes a test description, a feedback email, and Apple's review of the first
build.

In TestFlight, buying The Full Shake is free. On two real phones:

- [ ] Close the app and open it cold, five times. The first screen should always
      appear within a few seconds
- [ ] Send an offer in Messages, counter it from the other phone, shake on it
- [ ] In the app, send an offer with "send a bubble", and another as a link. The link
      should arrive with a picture
- [ ] Connect the two phones. Take the invite from a third account and check that it's
      turned away
- [ ] With both apps closed, send an offer. The other phone should show an alert with
      your name and what it's about. Tap it: the offer should open
- [ ] Add a debt, tap Undo within five seconds, and check nothing arrived
- [ ] Turn on airplane mode, record a payment, and check it says "doesn't know yet".
      Turn it off, open the app, and it should go
- [ ] Block the friend, then have them send something
- [ ] Share a group with two friends, one of them already connected and one not. The one
      who isn't should get in by themselves once they connect
- [ ] Have everyone add an expense. All the phones should show the same "To get even"
- [ ] With the app closed, have a friend add an expense that includes you. The alert
      should have the group's name, *your* name for the friend, and your part of it
- [ ] Have them add one that doesn't include you. It should arrive without a sound
- [ ] Pay somebody in the group. It should say it's waiting until they tap Got it
- [ ] Leave the group on one phone. The others should say so, and nobody's numbers change
- [ ] Walk away from an offer, close the sheet, then Undo it from the home screen
- [ ] Add each widget, change something in the app, and see it follow. Flip the
      large one. Tap a name in it. Hold down the app's icon and try the sizes there
- [ ] Add the Lock Screen ones. No amounts, until Settings > Widgets says so
- [ ] Record a payment, confirm it on the other phone, see both tabs drop
- [ ] Scan a real receipt
- [ ] Set a reminder for a few minutes away, close the app, wait
- [ ] Buy The Full Shake, delete the app, reinstall, Restore purchase
- [ ] Change the palette with "Matching app icon" on
- [ ] Flip the silent switch: sounds stop, buzzes don't
- [ ] Open a link in Safari and tap "Open it there"
- [ ] In Messages, start an offer and tap from Amount to What for? The keyboard
      should stay up. It closed by itself once in about ten Simulator runs

## 13. Send it

1. On the 1.0 page, pick the build.
2. Make sure The Full Shake is in the same submission.
3. Add for Review > Submit for Review.

**If they push back**

| They say | You say |
| --- | --- |
| It's a loan app (3.2.1) | It doesn't offer or broker loans. It records what two friends agreed. Point to the disclaimer and the 36% cap |
| It should use in-app purchase for payments (3.1.1) | Friends repaying each other happens outside the app, in payment apps. The only thing sold is The Full Shake, through Apple |
| It's a website in a wrapper (4.2) | Point to the iMessage extension, the document camera with on-device text recognition, widgets, iCloud sharing between friends and groups with notifications, haptics, stickers, and that it works offline |
| It needs moderation (1.2) | People only hear from friends who both said yes, and from groups a connected friend asked them into. Nothing is public. Disconnect, Block and Report are under Connected on a friend's page, and blocking also gets you out of any group you share |
| They can't find the purchase (2.1) | Settings button, top right of the home screen > The Full Shake |

## After release

- **Point the website at the App Store.** Put the app's Apple ID (the number) in
  `APP_STORE_ID` in `src/lib/brand.ts` and merge it. People who answer a link on an
  iPhone then get asked once if they want the app. Do it after it's live: before
  that, the link goes nowhere.
- Starting April 2027, apps built with the iOS 27.1 SDK or later also need
  screenshots for iPhone Duo.
- If an update changes what iCloud stores, deploy the setup again (step 10) before
  releasing it.
- In each update, raise `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION`, and
  write What's New.
