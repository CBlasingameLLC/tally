import Messages
import UIKit

/// The bubble the web code asked for (src/imessage/bubble.ts), whether it's
/// going out from inside Messages or from the app.
enum Bubble {
    static func make(_ words: [AnyHashable: Any], in session: MSSession = MSSession()) -> MSMessage? {
        guard let link = words["url"] as? String, let url = URL(string: link) else { return nil }
        let layout = MSMessageTemplateLayout()
        layout.image = (words["image"] as? String).flatMap { Data(base64Encoded: $0) }.flatMap(UIImage.init)
        layout.caption = words["caption"] as? String
        layout.subcaption = words["subcaption"] as? String
        let message = MSMessage(session: session)
        message.layout = layout
        message.url = url
        message.summaryText = words["summary"] as? String
        message.accessibilityLabel = layout.caption
        return message
    }
}
