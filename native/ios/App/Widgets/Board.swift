import Foundation

/// What the widgets show. The app writes it to the shared folder whenever
/// something changes, with every amount and sentence already worked out
/// (src/lib/board.ts). Nothing here knows about money.
struct Board: Decodable {
    /// Whose way it leans, which picks the color.
    enum Lean: String, Decodable { case me, them, even }

    struct Colors: Decodable {
        let me, meTint, them, themText, themLit, go, art: String
    }

    struct Total: Decodable {
        let over, overShort, amount: String
        let lean: Lean
        let share: Double
    }

    struct Row: Decodable {
        /// Only on `friends`.
        let id: Int?
        let title, detail, amount, note: String
        /// The detail where there's no room for all of it.
        let brief: String?
        let lean: Lean
        let mine: Bool?
        let path: String
    }

    struct Lock: Decodable {
        let line: String
        let score, next: String?
        let hideAmounts: Bool
    }

    let colors: Colors
    let total: Total
    let tabs, waiting, friends: [Row]
    let lock: Lock

    /// Nil until the app has been opened once.
    static func current() -> Board? {
        ChatBox.read("board.json").flatMap { try? read(Data($0.utf8)) }
    }

    /// Made-up friends, for the widget gallery. Written by tests/board.test.ts.
    static let sample: Board = {
        let file = Bundle.widgets.url(forResource: "sample-board", withExtension: "json")!
        return try! read(Data(contentsOf: file))
    }()

    private static func read(_ json: Data) throws -> Board {
        try JSONDecoder().decode(Board.self, from: json)
    }
}

/// The two halves of the tab.
enum Side: String {
    case tabs, waiting

    /// Which one the big widget was left on.
    static var flipped: Side {
        ChatBox.read("flip").flatMap(Side.init) ?? .tabs
    }
}

private final class InThisBundle {}

extension Bundle {
    /// The widgets' own, wherever they're being drawn: the UI tests draw them too.
    static let widgets = Bundle(for: InThisBundle.self)
}
