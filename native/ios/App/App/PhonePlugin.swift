import Capacitor
import MessageUI
import UIKit
import UserNotifications
import Vision
import VisionKit
import WidgetKit

/// What the web code can ask this phone to do. The other side is
/// src/features/native.ts, and the method names have to match.
@objc(PhonePlugin)
final class PhonePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PhonePlugin"
    let jsName = "Phone"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(recognizeText(_:))),
        CAPPluginMethod(#selector(scanReceipt(_:))),
        CAPPluginMethod(#selector(scheduleReminder(_:))),
        CAPPluginMethod(#selector(cancelReminder(_:))),
        CAPPluginMethod(#selector(shareText(_:))),
        CAPPluginMethod(#selector(sendBubble(_:))),
        CAPPluginMethod(#selector(shareFile(_:))),
        CAPPluginMethod(#selector(feel(_:))),
        CAPPluginMethod(#selector(statusBar(_:))),
        CAPPluginMethod(#selector(setIcon(_:))),
        CAPPluginMethod(#selector(unlockStatus(_:))),
        CAPPluginMethod(#selector(buyUnlock(_:))),
        CAPPluginMethod(#selector(restoreUnlock(_:))),
        CAPPluginMethod(#selector(openedTo(_:))),
        CAPPluginMethod(#selector(writeSnapshot(_:))),
        CAPPluginMethod(#selector(readEvents(_:))),
        CAPPluginMethod(#selector(clearEvents(_:))),
        CAPPluginMethod(#selector(openInbox(_:))),
        CAPPluginMethod(#selector(joinInbox(_:))),
        CAPPluginMethod(#selector(sendMail(_:))),
        CAPPluginMethod(#selector(readMail(_:))),
        CAPPluginMethod(#selector(clearMail(_:))),
        CAPPluginMethod(#selector(closeInbox(_:))),
        CAPPluginMethod(#selector(alertStatus(_:))),
        CAPPluginMethod(#selector(askForAlerts(_:))),
        CAPPluginMethod(#selector(openRoom(_:))),
        CAPPluginMethod(#selector(letIntoRoom(_:))),
        CAPPluginMethod(#selector(shutOutOfRoom(_:))),
        CAPPluginMethod(#selector(postToRoom(_:))),
        CAPPluginMethod(#selector(readRooms(_:))),
        CAPPluginMethod(#selector(closeRoom(_:))),
        CAPPluginMethod(#selector(writeGroups(_:))),
        CAPPluginMethod(#selector(writeBoard(_:))),
        CAPPluginMethod(#selector(saveCopy(_:))),
        CAPPluginMethod(#selector(readCopy(_:))),
    ]

    /// The scan waiting on the document camera.
    private var scan: CAPPluginCall?
    /// The bubble waiting on the person to press send.
    private var bubble: CAPPluginCall?
    private let speaker = Speaker()

    /// Where a spitshake:// link or an alert pointed when it opened the app from
    /// scratch, until the web code asks.
    @MainActor static var opened: String?

    override func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        Task { @MainActor in
            Shop.watch { [weak self] owned in
                self?.bridge?.eval(js: "window.onUnlock && window.onUnlock(\(owned))")
            }
        }
    }

    // MARK: Receipts

    /// Reads the words in a photo, and where each one sits: receipts are two
    /// columns, and only position puts a price back next to its item.
    @objc func recognizeText(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"),
              let data = Data(base64Encoded: base64),
              let photo = UIImage(data: data),
              let image = photo.cgImage else {
            call.reject("That photo couldn't be opened.")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            // Menus are full of names no dictionary knows.
            request.usesLanguageCorrection = false
            do {
                let handler = VNImageRequestHandler(cgImage: image, orientation: .init(photo.imageOrientation))
                try handler.perform([request])
            } catch {
                call.reject(error.localizedDescription)
                return
            }
            let boxes: [JSObject] = (request.results ?? []).compactMap { found in
                guard let text = found.topCandidates(1).first?.string else { return nil }
                let box = found.boundingBox
                // Vision measures up from the bottom; the web code expects down from the top.
                return [
                    "text": text,
                    "x": Double(box.minX),
                    "y": Double(1 - box.maxY),
                    "width": Double(box.width),
                    "height": Double(box.height),
                ]
            }
            call.resolve(["boxes": boxes])
        }
    }

    @objc func scanReceipt(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard VNDocumentCameraViewController.isSupported, self.scan == nil else {
                call.reject("The document camera isn't available.")
                return
            }
            self.scan = call
            let camera = VNDocumentCameraViewController()
            camera.delegate = self
            self.present(camera)
        }
    }

    // MARK: Reminders

    @objc func scheduleReminder(_ call: CAPPluginCall) {
        guard let id = call.getInt("id"), let at = call.getDouble("at") else {
            call.reject("A reminder needs an id and a time.")
            return
        }
        let content = UNMutableNotificationContent()
        content.title = call.getString("title") ?? ""
        content.body = call.getString("body") ?? ""
        content.sound = .default
        let when = Calendar.current.dateComponents(
            [.year, .month, .day, .hour, .minute],
            from: Date(timeIntervalSince1970: at / 1000)
        )
        let request = UNNotificationRequest(
            identifier: Self.reminderId(id),
            content: content,
            trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)
        )
        // Asks the first time only. Turned down, reminders still show in the app.
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { allowed, _ in
            guard allowed else {
                call.resolve()
                return
            }
            center.add(request) { error in
                if let error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        }
    }

    @objc func cancelReminder(_ call: CAPPluginCall) {
        if let id = call.getInt("id") {
            let ids = [Self.reminderId(id)]
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids)
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids)
        }
        call.resolve()
    }

    private static func reminderId(_ id: Int) -> String { "reminder-\(id)" }

    // MARK: Sharing

    @objc func shareText(_ call: CAPPluginCall) {
        var items: [Any] = [call.getString("text") ?? ""]
        // The link goes as a link of its own, so Messages shows its picture
        // instead of its address.
        if let link = call.getString("url").flatMap(URL.init(string:)) { items.append(link) }
        share(items) { completed in
            call.resolve(["completed": completed])
        }
    }

    /// Opens Messages on top of the app with the same bubble the iMessage
    /// extension makes. Only the person can press send.
    @objc func sendBubble(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard MFMessageComposeViewController.canSendText(), self.bubble == nil,
                  let message = Bubble.make(call.options) else {
                call.reject("This phone can't send messages right now. Send it as a link instead.")
                return
            }
            self.bubble = call
            let compose = MFMessageComposeViewController()
            compose.message = message
            compose.recipients = call.getString("to").map { [$0] }
            compose.messageComposeDelegate = self
            self.present(compose)
        }
    }

    @objc func shareFile(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), !name.contains("/"),
              let contents = call.getString("contents") else {
            call.reject("A file needs a name and contents.")
            return
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try Data(contents.utf8).write(to: file, options: .atomic)
        } catch {
            call.reject(error.localizedDescription)
            return
        }
        share([file]) { _ in
            try? FileManager.default.removeItem(at: file)
            call.resolve()
        }
    }

    private func share(_ items: [Any], then done: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, completed, _, _ in done(completed) }
            self.present(sheet)
        }
    }

    private func present(_ controller: UIViewController) {
        guard let root = bridge?.viewController else { return }
        // On an iPad the share sheet is a popover and has to point at something.
        controller.popoverPresentationController?.sourceView = root.view
        controller.popoverPresentationController?.sourceRect = CGRect(x: root.view.bounds.midX, y: root.view.bounds.maxY, width: 0, height: 0)
        root.present(controller, animated: true)
    }

    // MARK: Look and feel

    @objc func feel(_ call: CAPPluginCall) {
        if let sound = call.getString("sound") { speaker.play(sound) }
        if let buzz = call.getString("buzz") {
            DispatchQueue.main.async { Buzz.play(buzz) }
        }
        call.resolve()
    }

    @objc func setIcon(_ call: CAPPluginCall) {
        let name = call.getString("name")
        DispatchQueue.main.async {
            guard UIApplication.shared.alternateIconName != name else {
                call.resolve()
                return
            }
            UIApplication.shared.setAlternateIconName(name) { error in
                if let error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        }
    }

    /// Dark text over the lime screens, light text over the blue one.
    @objc func statusBar(_ call: CAPPluginCall) {
        let light = call.getBool("light") ?? false
        DispatchQueue.main.async {
            self.bridge?.statusBarStyle = light ? .lightContent : .darkContent
            call.resolve()
        }
    }

    // MARK: The Full Shake

    @objc func unlockStatus(_ call: CAPPluginCall) {
        Task { @MainActor in
            var status: JSObject = ["owned": await Shop.owned()]
            if let price = try? await Shop.price() { status["price"] = price }
            call.resolve(status)
        }
    }

    @objc func buyUnlock(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                call.resolve(["result": try await Shop.buy()])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func restoreUnlock(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                call.resolve(["owned": try await Shop.restore()])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    // MARK: Links

    @objc func openedTo(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(Self.opened.map { ["path": $0] } ?? [:])
            Self.opened = nil
        }
    }

    // MARK: Messages

    @objc func writeSnapshot(_ call: CAPPluginCall) {
        do {
            try ChatBox.write(call.getString("json") ?? "", to: "snapshot.json")
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func readEvents(_ call: CAPPluginCall) {
        let events: [JSObject] = ChatBox.events().map { ["file": $0.file, "json": $0.json] }
        call.resolve(["events": events])
    }

    @objc func clearEvents(_ call: CAPPluginCall) {
        ChatBox.remove(files: call.getArray("files", String.self) ?? [])
        call.resolve()
    }

    // MARK: Connected friends (Mailbox.swift)

    /// Runs something that may fail with words for the person.
    private func answer(_ call: CAPPluginCall, _ work: @escaping () async throws -> JSObject) {
        Task {
            do {
                call.resolve(try await work())
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func openInbox(_ call: CAPPluginCall) {
        let inbox = call.getString("inbox") ?? "", name = call.getString("name") ?? ""
        let invite = call.getBool("invite") ?? true
        answer(call) { ["link": try await Mailbox.open(inbox, name: name, invite: invite).absoluteString] }
    }

    @objc func joinInbox(_ call: CAPPluginCall) {
        guard let link = call.getString("link").flatMap(URL.init(string:)) else {
            call.reject("That isn't an invite.")
            return
        }
        answer(call) { ["outbox": try await Mailbox.join(link)] }
    }

    @objc func sendMail(_ call: CAPPluginCall) {
        let outbox = call.getString("outbox") ?? "", code = call.getString("code") ?? "", line = call.getString("line") ?? ""
        answer(call) { ["sent": try await Mailbox.send(to: outbox, code: code, line: line)] }
    }

    @objc func readMail(_ call: CAPPluginCall) {
        let inboxes = (call.getArray("inboxes", JSObject.self) ?? []).compactMap { box -> (inbox: String, name: String)? in
            guard let inbox = box["inbox"] as? String, let name = box["name"] as? String else { return nil }
            return (inbox, name)
        }
        answer(call) {
            let (letters, gone) = try await Mailbox.read(inboxes)
            let mail: [JSObject] = letters.map { ["uid": $0.uid, "inbox": $0.inbox, "code": $0.code] }
            return ["mail": mail, "gone": gone]
        }
    }

    @objc func clearMail(_ call: CAPPluginCall) {
        let inbox = call.getString("inbox") ?? "", uids = call.getArray("uids", String.self) ?? []
        answer(call) {
            try await Mailbox.clear(uids, from: inbox)
            return [:]
        }
    }

    @objc func closeInbox(_ call: CAPPluginCall) {
        let inbox = call.getString("inbox"), outbox = call.getString("outbox")
        answer(call) {
            try await Mailbox.close(inbox: inbox, outbox: outbox)
            return [:]
        }
    }

    @objc func alertStatus(_ call: CAPPluginCall) {
        answer(call) { ["alerts": await Mailbox.alerts()] }
    }

    @objc func askForAlerts(_ call: CAPPluginCall) {
        answer(call) {
            await Mailbox.askForAlerts()
            return [:]
        }
    }

    // MARK: Shared groups (Rooms.swift)

    @objc func openRoom(_ call: CAPPluginCall) {
        let room = call.getString("room") ?? "", name = call.getString("name") ?? ""
        answer(call) {
            try await Rooms.open(room, name: name)
            return [:]
        }
    }

    @objc func letIntoRoom(_ call: CAPPluginCall) {
        let room = call.getString("room") ?? ""
        answer(call) {
            let (link, guest) = try await Rooms.letIn(to: room)
            return ["link": link.absoluteString, "guest": guest]
        }
    }

    @objc func shutOutOfRoom(_ call: CAPPluginCall) {
        let room = call.getString("room") ?? "", guest = call.getString("guest") ?? ""
        answer(call) {
            try await Rooms.shutOut(guest, of: room)
            return [:]
        }
    }

    @objc func postToRoom(_ call: CAPPluginCall) {
        let room = call.getString("room") ?? ""
        let letters = (call.getArray("letters", JSObject.self) ?? []).compactMap { letter -> Rooms.Letter? in
            guard let key = letter["key"] as? String, let code = letter["code"] as? String else { return nil }
            return .init(key: key, code: code, line: letter["line"] as? String, lines: letter["lines"] as? String)
        }
        answer(call) {
            guard let left = try await Rooms.post(letters, to: room) else { return [:] }
            let times: JSObject = left.mapValues { Self.milliseconds($0) }
            return ["left": times]
        }
    }

    @objc func readRooms(_ call: CAPPluginCall) {
        let rooms = (call.getArray("rooms", JSObject.self) ?? []).compactMap { it -> (room: String, name: String, since: String?)? in
            guard let room = it["room"] as? String, let name = it["name"] as? String else { return nil }
            return (room, name, it["since"] as? String)
        }
        answer(call) {
            let pages: [JSObject] = try await Rooms.read(rooms).map { page in
                let letters: [JSObject] = page.letters.map {
                    ["key": $0.key, "code": $0.code, "by": $0.by, "at": Self.milliseconds($0.at)]
                }
                var it: JSObject = ["room": page.room, "letters": letters, "gone": page.gone]
                if let since = page.since { it["since"] = since }
                return it
            }
            return ["pages": pages]
        }
    }

    @objc func closeRoom(_ call: CAPPluginCall) {
        let room = call.getString("room") ?? ""
        answer(call) {
            try await Rooms.close(room)
            return [:]
        }
    }

    /// Who's who in each group, for their alerts (Alerts/).
    @objc func writeGroups(_ call: CAPPluginCall) {
        do {
            try ChatBox.write(call.getString("json") ?? "", to: "groups.json")
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    /// The way JavaScript tells time.
    private static func milliseconds(_ date: Date) -> Int { Int((date.timeIntervalSince1970 * 1000).rounded()) }

    // MARK: Widgets

    @objc func writeBoard(_ call: CAPPluginCall) {
        do {
            try ChatBox.write(call.getString("json") ?? "", to: "board.json")
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    // MARK: Safety copy

    private static let copy = URL.applicationSupportDirectory.appendingPathComponent("safety-copy.json")

    @objc func saveCopy(_ call: CAPPluginCall) {
        do {
            try FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
            try Data((call.getString("json") ?? "").utf8).write(
                to: Self.copy, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
            )
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func readCopy(_ call: CAPPluginCall) {
        if let json = try? String(contentsOf: Self.copy, encoding: .utf8) {
            call.resolve(["json": json])
        } else {
            call.resolve()
        }
    }
}

/// Alerts from connected friends and shared groups. Capacitor passes these on.
extension PhonePlugin: NotificationHandlerProtocol {
    /// One came in while the app is open: show it, and take in what it's about.
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        bridge?.eval(js: "window.onMail && window.onMail()")
        // Watching that very group: it's about to show up right there.
        if let page = bridge?.webView?.url?.fragment, let path = Mailbox.path(in: notification),
           path.hasPrefix("group/"), page == "/\(path)" { return [] }
        return [.banner, .sound]
    }

    func didReceive(response: UNNotificationResponse) {
        guard let path = Self.path(for: response) else { return }
        Task { @MainActor in
            // From scratch, SceneDelegate has it already, and the page isn't there to tell.
            guard Self.opened == nil else { return }
            (self.bridge?.viewController as? MainViewController)?.open(path)
        }
    }

    /// Where a tapped alert should lead. src/features/native.ts#goTo takes it from here.
    static func path(for response: UNNotificationResponse) -> String? {
        Mailbox.path(in: response.notification)
    }
}

extension PhonePlugin: VNDocumentCameraViewControllerDelegate {
    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let pages = (0..<scan.pageCount).map { scan.imageOfPage(at: $0) }
        finish(controller, with: Self.stack(pages)?.jpegData(compressionQuality: 0.85))
    }

    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        finish(controller, with: nil)
    }

    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        finish(controller, with: nil)
    }

    private func finish(_ controller: UIViewController, with jpeg: Data?) {
        controller.dismiss(animated: true)
        scan?.resolve(jpeg.map { ["image": $0.base64EncodedString()] } ?? [:])
        scan = nil
    }

    /// A long receipt takes a few shots. Joined top to bottom, they read as one.
    private static func stack(_ pages: [UIImage]) -> UIImage? {
        guard !pages.isEmpty else { return nil }
        let width: CGFloat = 1600
        let heights = pages.map { $0.size.height * width / max($0.size.width, 1) }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let size = CGSize(width: width, height: heights.reduce(0, +))
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            var y: CGFloat = 0
            for (page, height) in zip(pages, heights) {
                page.draw(in: CGRect(x: 0, y: y, width: width, height: height))
                y += height
            }
        }
    }
}

extension PhonePlugin: MFMessageComposeViewControllerDelegate {
    func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
        controller.dismiss(animated: true)
        if result == .failed {
            bubble?.reject("That didn't send. Try it as a link instead.")
        } else {
            bubble?.resolve(["sent": result == .sent])
        }
        bubble = nil
    }
}

private extension CGImagePropertyOrientation {
    init(_ orientation: UIImage.Orientation) {
        switch orientation {
        case .up: self = .up
        case .down: self = .down
        case .left: self = .left
        case .right: self = .right
        case .upMirrored: self = .upMirrored
        case .downMirrored: self = .downMirrored
        case .leftMirrored: self = .leftMirrored
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}
