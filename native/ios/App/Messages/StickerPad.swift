import Messages
import UIKit

/// The sticker drawer. Tap to send one, or peel it off onto a message.
final class StickerPad: MSStickerBrowserViewController {
    /// File name in Stickers/, and what VoiceOver says.
    private static let all = [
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

    private let stickers = StickerPad.all.compactMap { file, says in
        Bundle.main.url(forResource: file, withExtension: "png", subdirectory: "Stickers")
            .flatMap { try? MSSticker(contentsOfFileURL: $0, localizedDescription: says) }
    }

    init() {
        super.init(stickerSize: .regular)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("Made in code")
    }

    override func numberOfStickers(in stickerBrowserView: MSStickerBrowserView) -> Int {
        stickers.count
    }

    override func stickerBrowserView(_ stickerBrowserView: MSStickerBrowserView, stickerAt index: Int) -> MSSticker {
        stickers[index]
    }
}
