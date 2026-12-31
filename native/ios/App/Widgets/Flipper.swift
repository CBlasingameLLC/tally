import AppIntents
import SwiftUI

/// The switch on the widget that has both lists.
@available(iOS 17, *)
struct Flipper: View {
    let board: Board
    let side: Side
    /// The color of words on the field behind it.
    let on: Color

    var body: some View {
        HStack(spacing: 0) {
            half(.tabs, "On the tab")
            half(.waiting, board.waiting.isEmpty ? "Waiting" : "Waiting \(board.waiting.count)")
        }
        .padding(3)
        .background(Color.ink.opacity(0.25), in: RoundedRectangle(cornerRadius: 13))
    }

    private func half(_ which: Side, _ words: String) -> some View {
        Button(intent: FlipIntent(to: which)) {
            Text(words)
                .font(.rubik(15))
                .foregroundStyle(which == side ? Color.ink : on)
                .frame(maxWidth: .infinity, minHeight: 32)
                .background(which == side ? .white : .clear, in: RoundedRectangle(cornerRadius: 10))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(which == side ? .isSelected : [])
    }
}

@available(iOS 17, *)
struct FlipIntent: AppIntent {
    static let title: LocalizedStringResource = "Flip the tab"
    static let isDiscoverable = false

    @Parameter(title: "Side") var side: String

    init() {}

    init(to side: Side) {
        self.side = side.rawValue
    }

    /// iOS draws the widget again as soon as this is done.
    func perform() async throws -> some IntentResult {
        try ChatBox.write(side, to: "flip")
        return .result()
    }
}
