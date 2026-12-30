import UIKit

/// The taps you feel. The names come from src/lib/feel.ts, for both the app and
/// the iMessage extension.
@MainActor
enum Buzz {
    private static let select = UISelectionFeedbackGenerator()
    private static let outcome = UINotificationFeedbackGenerator()
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let rigid = UIImpactFeedbackGenerator(style: .rigid)

    static func play(_ name: String) {
        switch name {
        case "selection": select.selectionChanged()
        case "light": light.impactOccurred()
        case "soft": soft.impactOccurred()
        case "medium": medium.impactOccurred()
        case "rigid": rigid.impactOccurred()
        case "success": outcome.notificationOccurred(.success)
        case "error": outcome.notificationOccurred(.error)
        default: break
        }
    }
}
