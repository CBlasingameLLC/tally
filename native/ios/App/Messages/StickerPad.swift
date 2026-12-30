import Messages
import UIKit

/// One drawer of stickers. Tap to send one, or peel it off onto a message.
final class StickerPad: MSStickerBrowserViewController {
    /// File name in Stickers/, and what VoiceOver says.
    typealias Named = (file: String, says: String)

    static let nice: [Named] = [
        ("deal", "Deal!"),
        ("no-deal", "No deal"),
        ("counter", "A little less?"),
        ("spot-me", "Spot me?"),
        ("got-you", "I got you"),
        ("sent-it", "Sent it"),
        ("pay-up", "Ahem."),
        ("even", "All even"),
        ("receipts", "I have receipts"),
        ("tacos", "Tacos count as money"),
        ("dishes", "Dishes equals paid"),
        ("treat", "My treat"),
        ("broke", "Broke til Friday"),
        ("backsies", "No backsies"),
    ]

    static let petty: [Named] = [
        ("noted", "Noted."),
        ("still-waiting", "Still waiting"),
        ("wow-ok", "Wow. OK."),
        ("lobster", "You had the lobster"),
        ("had-water", "I only had water"),
        ("take-your-time", "Take your time"),
        ("you-said-friday", "You said Friday"),
        ("interest", "Interest is brewing"),
    ]

    /// These come with The Full Shake.
    static let pettiest: [Named] = [
        ("seen-unpaid", "Seen. Unpaid."),
        ("bank-closed", "Bank of me is closed"),
        ("so-sad", "So sad. Still owed"),
        ("debtday", "Happy debtday"),
        ("my-mom", "My lawyer is my mom"),
        ("the-beach", "How was the beach?"),
        ("rip-savings", "RIP my savings"),
        ("cute-excuse", "Cute excuse"),
    ]

    private var stickers: [MSSticker]

    init(_ named: [Named]) {
        stickers = Self.load(named)
        super.init(stickerSize: .regular)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("Made in code")
    }

    /// Swap what's in the drawer.
    func show(_ named: [Named]) {
        guard named.count != stickers.count else { return }
        stickers = Self.load(named)
        stickerBrowserView.reloadData()
    }

    private static func load(_ named: [Named]) -> [MSSticker] {
        named.compactMap { file, says in
            Bundle.main.url(forResource: file, withExtension: "png", subdirectory: "Stickers")
                .flatMap { try? MSSticker(contentsOfFileURL: $0, localizedDescription: says) }
        }
    }

    override func numberOfStickers(in stickerBrowserView: MSStickerBrowserView) -> Int {
        stickers.count
    }

    override func stickerBrowserView(_ stickerBrowserView: MSStickerBrowserView, stickerAt index: Int) -> MSSticker {
        stickers[index]
    }
}
