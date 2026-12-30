import Messages
import UIKit
import WebKit

/// The app inside iMessage: deals, and two drawers of stickers.
///
/// The deals screens are web code (src/imessage), built into one file and shown
/// here. This class only does what the web can't: put bubbles in the chat, read
/// the one that was tapped, and leave word for the app. The calls it answers
/// are listed in src/imessage/host.ts.
@objc(MessagesViewController)
final class MessagesViewController: MSMessagesAppViewController {
    private let tabs = UISegmentedControl(items: ["Deals", "Nice", "Petty"])
    private let nice = StickerPad(StickerPad.nice)
    private let petty = StickerPad(StickerPad.petty)
    private lazy var more = makeMoreButton()
    private lazy var pettyDrawer = UIStackView(arrangedSubviews: [petty.view, more])
    private lazy var deals = makeWebView()
    /// One for each tab, in order.
    private lazy var pages: [UIView] = [deals, nice.view, pettyDrawer]

    /// Web code that asked how things stand before Messages had told us.
    private var loadsWaiting: [(Any?, String?) -> Void] = []
    /// What to write down if the bubble in the text field really gets sent.
    private var drafts: [URL: [String]] = [:]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        tabs.selectedSegmentIndex = 0
        tabs.addTarget(self, action: #selector(switchTab), for: .valueChanged)
        addChild(nice)
        addChild(petty)
        pettyDrawer.axis = .vertical
        for item in [tabs] + pages {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        nice.didMove(toParent: self)
        petty.didMove(toParent: self)
        showPage()

        var constraints = [
            tabs.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            tabs.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            tabs.widthAnchor.constraint(equalToConstant: 240),
        ]
        for page in pages {
            constraints += [
                page.topAnchor.constraint(equalTo: tabs.bottomAnchor, constant: 8),
                page.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                page.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                page.bottomAnchor.constraint(equalTo: page == pettyDrawer ? view.safeAreaLayoutGuide.bottomAnchor : view.bottomAnchor),
            ]
        }
        NSLayoutConstraint.activate(constraints)
    }

    private func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(
            WeakHandler(self), contentWorld: .page, name: "host"
        )
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        if let page = Bundle.main.url(forResource: "imessage", withExtension: "html"),
           let html = try? String(contentsOf: page, encoding: .utf8) {
            webView.loadHTMLString(html, baseURL: nil)
        }
        return webView
    }

    /// The one mention of what's for sale. Only the app can sell it, so that's
    /// where this goes.
    private func makeMoreButton() -> UIButton {
        var look = UIButton.Configuration.filled()
        look.title = "\(StickerPad.pettiest.count) more in The Full Shake"
        look.baseBackgroundColor = UIColor(red: 0.85, green: 0.95, blue: 0.29, alpha: 1)
        look.baseForegroundColor = UIColor(red: 0.08, green: 0.10, blue: 0.23, alpha: 1)
        look.cornerStyle = .large
        look.contentInsets = .init(top: 14, leading: 16, bottom: 14, trailing: 16)
        look.background.backgroundInsets = .init(top: 4, leading: 12, bottom: 4, trailing: 12)
        return UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in
            Buzz.play("light")
            let scheme = Bundle.main.object(forInfoDictionaryKey: "AppScheme") as? String ?? ""
            guard let url = URL(string: "\(scheme)://unlock") else { return }
            self?.extensionContext?.open(url)
        })
    }

    @objc private func switchTab() {
        Buzz.play("selection")
        showPage()
    }

    private func showPage() {
        for (index, page) in pages.enumerated() {
            let showing = index == tabs.selectedSegmentIndex
            guard page.isHidden == showing else { continue }
            page.isHidden = !showing
            guard showing, !UIAccessibility.isReduceMotionEnabled else { continue }
            page.alpha = 0
            page.transform = CGAffineTransform(translationX: 0, y: 12)
            UIView.animate(withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0) {
                page.alpha = 1
                page.transform = .identity
            }
        }
    }

    /// The app leaves word here when The Full Shake is bought (see Shop.swift).
    private func stockPettyDrawer() {
        let unlocked = ChatBox.read("unlocked") == "yes"
        petty.show(StickerPad.petty + (unlocked ? StickerPad.pettiest : []))
        more.isHidden = unlocked
    }

    // MARK: What Messages tells us

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        stockPettyDrawer()
        if loadsWaiting.isEmpty {
            tellWeb(about: conversation)
        } else {
            let start = start(for: conversation)
            loadsWaiting.forEach { $0(start, nil) }
            loadsWaiting = []
        }
    }

    override func didSelect(_ message: MSMessage, conversation: MSConversation) {
        super.didSelect(message, conversation: conversation)
        tellWeb(about: conversation)
    }

    override func didStartSending(_ message: MSMessage, conversation: MSConversation) {
        super.didStartSending(message, conversation: conversation)
        guard let url = message.url, let events = drafts.removeValue(forKey: url) else { return }
        try? ChatBox.add(events: events)
        deals.evaluateJavaScript("window.onSent && window.onSent()")
    }

    /// Ignored by the page until it has loaded and asked for itself.
    private func tellWeb(about conversation: MSConversation) {
        if conversation.selectedMessage != nil {
            tabs.selectedSegmentIndex = 0
            showPage()
        }
        guard let data = try? JSONSerialization.data(withJSONObject: start(for: conversation)),
              let json = String(data: data, encoding: .utf8) else { return }
        deals.evaluateJavaScript("window.onHost && window.onHost(\(json))")
    }

    private func start(for conversation: MSConversation) -> [String: Any] {
        // A bubble still in the text field hasn't been sent, so there's nothing to open.
        let tapped = conversation.selectedMessage.flatMap { $0.isPending ? nil : $0.url }
        var start: [String: Any] = [
            "selected": tapped?.absoluteString ?? "",
            "waiting": ChatBox.events().map(\.json),
            "chat": conversation.remoteParticipantIdentifiers.map(\.uuidString).sorted().joined(separator: ","),
            "group": conversation.remoteParticipantIdentifiers.count > 1,
        ]
        start["snapshot"] = ChatBox.read("snapshot.json")
        start["memory"] = ChatBox.read("memory.json")
        return start
    }

    // MARK: What the web asks for

    fileprivate func answer(_ body: Any, reply: @escaping (Any?, String?) -> Void) {
        guard let call = body as? [String: Any], let method = call["method"] as? String else {
            reply(nil, "Unreadable call")
            return
        }
        guard let conversation = activeConversation else {
            if method == "load" { loadsWaiting.append(reply) } else { reply(nil, "No conversation is open") }
            return
        }
        do {
            switch method {
            case "load":
                reply(start(for: conversation), nil)
            case "send":
                send(call, in: conversation, reply: reply)
            case "insertText":
                conversation.insertText(call["text"] as? String ?? "") { error in
                    DispatchQueue.main.async { reply(nil, error?.localizedDescription) }
                }
            case "enqueue":
                try ChatBox.add(events: call["events"] as? [String] ?? [])
                reply(nil, nil)
            case "remember":
                try ChatBox.write(call["memory"] as? String ?? "", to: "memory.json")
                reply(nil, nil)
            case "buzz":
                Buzz.play(call["kind"] as? String ?? "")
                reply(nil, nil)
            case "expand":
                requestPresentationStyle(.expanded)
                reply(nil, nil)
            case "collapse":
                requestPresentationStyle(.compact)
                reply(nil, nil)
            default:
                reply(nil, "Unknown call: \(method)")
            }
        } catch {
            reply(nil, error.localizedDescription)
        }
    }

    /// Puts a bubble in the text field. Only the person can press send.
    private func send(_ call: [String: Any], in conversation: MSConversation, reply: @escaping (Any?, String?) -> Void) {
        guard let link = call["url"] as? String, let url = URL(string: link) else {
            reply(nil, "The bubble has no link")
            return
        }
        // Sharing a session makes the new bubble take the old one's place.
        let answering = call["reply"] as? Bool == true ? conversation.selectedMessage?.session : nil
        let message = MSMessage(session: answering ?? MSSession())
        let layout = MSMessageTemplateLayout()
        layout.image = (call["image"] as? String).flatMap { Data(base64Encoded: $0) }.flatMap(UIImage.init)
        layout.caption = call["caption"] as? String
        layout.subcaption = call["subcaption"] as? String
        message.layout = layout
        message.url = url
        message.summaryText = call["summary"] as? String
        message.accessibilityLabel = layout.caption

        drafts[url] = call["events"] as? [String] ?? []
        conversation.insert(message) { error in
            DispatchQueue.main.async { reply(nil, error?.localizedDescription) }
        }
    }
}

/// The web view keeps a strong hold on its handler, and the view controller on
/// the web view. This breaks the circle.
private final class WeakHandler: NSObject, WKScriptMessageHandlerWithReply {
    private weak var controller: MessagesViewController?

    init(_ controller: MessagesViewController) {
        self.controller = controller
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard let controller else {
            replyHandler(nil, "Closed")
            return
        }
        controller.answer(message.body, reply: replyHandler)
    }
}
