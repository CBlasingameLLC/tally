import Messages
import UIKit
import WebKit

/// The app inside iMessage: deals on one side, stickers on the other.
///
/// The deals screens are web code (src/imessage), built into one file and shown
/// here. This class only does what the web can't: put bubbles in the chat, read
/// the one that was tapped, and leave word for the app. The calls it answers
/// are listed in src/imessage/host.ts.
@objc(MessagesViewController)
final class MessagesViewController: MSMessagesAppViewController {
    private let tabs = UISegmentedControl(items: ["Deals", "Stickers"])
    private let stickers = StickerPad()
    private lazy var deals = makeWebView()

    /// Web code that asked how things stand before Messages had told us.
    private var loadsWaiting: [(Any?, String?) -> Void] = []
    /// What to write down if the bubble in the text field really gets sent.
    private var drafts: [URL: [String]] = [:]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        tabs.selectedSegmentIndex = 0
        tabs.addTarget(self, action: #selector(switchTab), for: .valueChanged)
        addChild(stickers)
        for item in [tabs, deals, stickers.view!] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        stickers.didMove(toParent: self)
        stickers.view.isHidden = true

        var constraints = [
            tabs.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            tabs.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            tabs.widthAnchor.constraint(equalToConstant: 240),
        ]
        for page in [deals, stickers.view!] {
            constraints += [
                page.topAnchor.constraint(equalTo: tabs.bottomAnchor, constant: 8),
                page.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                page.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                page.bottomAnchor.constraint(equalTo: view.bottomAnchor),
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

    @objc private func switchTab() {
        deals.isHidden = tabs.selectedSegmentIndex != 0
        stickers.view.isHidden = tabs.selectedSegmentIndex != 1
    }

    // MARK: What Messages tells us

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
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
            switchTab()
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
