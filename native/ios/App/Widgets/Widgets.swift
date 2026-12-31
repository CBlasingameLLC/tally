import AppIntents
import SwiftUI
import WidgetKit

@main
struct TabWidgets: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17, *) {
            FlipWidget()
            FriendWidget()
        }
        TabWidget()
        WaitingWidget()
        ScoreWidget()
        MoveWidget()
        ShortcutsWidget()
    }
}

struct BoardEntry: TimelineEntry {
    let date = Date()
    let board: Board?
    /// Only the widget that follows one friend.
    var friend: Board.Row?
}

/// Nothing changes on a schedule: the app says when to draw again.
struct BoardProvider: TimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        BoardEntry(board: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (BoardEntry) -> Void) {
        completion(BoardEntry(board: Board.current() ?? (context.isPreview ? .sample : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<BoardEntry>) -> Void) {
        completion(Timeline(entries: [BoardEntry(board: Board.current())], policy: .never))
    }
}

/// Fills in for the board until there is one.
private struct WithBoard<Content: View>: View {
    let entry: BoardEntry
    @ViewBuilder let content: (Board) -> Content

    var body: some View {
        if let board = entry.board { content(board) } else { EmptyFace() }
    }
}

private extension View {
    /// The lists bring their own color along the edge, so the paper goes behind.
    func onPaper(_ board: Board) -> some View {
        modifier(OnPaper(board: board))
    }
}

private struct OnPaper: ViewModifier {
    let board: Board
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        content.widgetBackground(scheme == .dark ? .night : .white).widgetURL(appLink("home"))
    }
}

@available(iOS 17, *)
struct FlipWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "flip", provider: BoardProvider()) { entry in
            WithBoard(entry: entry) { board in
                ListFace(board: board, side: .flipped, tall: true, flips: true).onPaper(board)
            }
        }
        .configurationDisplayName("The whole tab")
        .description("Who owes who, and what's still waiting. Tap to flip between them.")
        .supportedFamilies([.systemLarge])
        .contentMarginsDisabled()
    }
}

struct TabWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "tab", provider: BoardProvider()) { entry in
            WithBoard(entry: entry) { SideFace(board: $0, side: .tabs) }
        }
        .configurationDisplayName("On the tab")
        .description("Who owes who. Stack it with Waiting and swipe between the two.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct WaitingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "waiting", provider: BoardProvider()) { entry in
            WithBoard(entry: entry) { SideFace(board: $0, side: .waiting) }
        }
        .configurationDisplayName("Waiting")
        .description("Offers nobody's answered and payments nobody's confirmed.")
        .supportedFamilies([.systemMedium, .systemLarge, .accessoryRectangular])
        .contentMarginsDisabled()
    }
}

private struct SideFace: View {
    let board: Board
    let side: Side
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .accessoryRectangular {
            LockWaiting(board: board).widgetBackground(.clear)
        } else {
            ListFace(board: board, side: side, tall: family == .systemLarge).onPaper(board)
        }
    }
}

struct ScoreWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "score", provider: BoardProvider()) { entry in
            WithBoard(entry: entry) { ScoreFamilies(board: $0) }
        }
        .configurationDisplayName("The score")
        .description("Your total, and who's ahead.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

private struct ScoreFamilies: View {
    let board: Board
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryCircular: LockCircle(board: board).widgetBackground(.clear)
        case .accessoryInline: Text(board.lock.line)
        default: ScoreFace(board: board)
        }
    }
}

struct MoveWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "move", provider: BoardProvider()) { entry in
            WithBoard(entry: entry) { MoveFace(board: $0) }
        }
        .configurationDisplayName("Your move")
        .description("The next thing to answer.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

struct ShortcutsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "shortcuts", provider: BoardProvider()) { entry in
            ShortcutsFamilies(board: entry.board ?? .sample)
        }
        .configurationDisplayName("Shortcuts")
        .description("Straight to the camera, or straight to an offer.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
        .contentMarginsDisabled()
    }
}

private struct ShortcutsFamilies: View {
    let board: Board
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .accessoryCircular {
            LockScan().widgetBackground(.clear)
        } else {
            ShortcutsFace(board: board, wide: family == .systemMedium)
        }
    }
}

// MARK: One friend, picked by holding the widget down

@available(iOS 17, *)
struct FriendWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "friend", intent: PickFriend.self, provider: FriendProvider()) { entry in
            WithBoard(entry: entry) { FriendFace(board: $0, friend: entry.friend) }
        }
        .configurationDisplayName("One friend")
        .description("Your tab with one person. Good for roommates.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

@available(iOS 17, *)
struct FriendProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        BoardEntry(board: .sample, friend: Board.sample.friends.first)
    }

    func snapshot(for intent: PickFriend, in context: Context) async -> BoardEntry {
        let board = Board.current() ?? (context.isPreview ? .sample : nil)
        // The gallery shows somebody before anyone's been picked.
        let friend = intent.friend?.id ?? board?.friends.first?.id
        return BoardEntry(board: board, friend: board?.friends.first { $0.id == friend })
    }

    func timeline(for intent: PickFriend, in context: Context) async -> Timeline<BoardEntry> {
        let board = Board.current()
        let friend = board?.friends.first { $0.id == intent.friend?.id }
        return Timeline(entries: [BoardEntry(board: board, friend: friend)], policy: .never)
    }
}

@available(iOS 17, *)
struct PickFriend: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "One friend"

    @Parameter(title: "Friend") var friend: FriendEntity?
}

@available(iOS 17, *)
struct FriendEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Friend"
    static let defaultQuery = FriendQuery()

    let id: Int
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

@available(iOS 17, *)
struct FriendQuery: EntityQuery {
    func entities(for identifiers: [Int]) async throws -> [FriendEntity] {
        everyone().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [FriendEntity] {
        everyone()
    }

    func defaultResult() async -> FriendEntity? {
        everyone().first
    }

    private func everyone() -> [FriendEntity] {
        (Board.current()?.friends ?? []).compactMap { friend in
            friend.id.map { FriendEntity(id: $0, name: friend.title) }
        }
    }
}
