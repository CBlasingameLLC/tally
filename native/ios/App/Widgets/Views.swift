import SwiftUI
import WidgetKit

// The widgets' faces, with nothing about timelines, so that the UI tests can
// draw them too (UITests/WidgetTests.swift).

/// One of the two lists, under or beside its headline.
struct ListFace: View {
    let board: Board
    let side: Side
    /// The tall one has the headline on top; the wide one has it on the left.
    let tall: Bool
    /// With a switch to turn it over (iOS 17).
    var flips = false

    private var rows: [Board.Row] { side == .tabs ? board.tabs : board.waiting }

    var body: some View {
        Painted(board: board) { paint in
            let field = paint.field(side == .tabs ? board.total.lean : .even)
            if tall {
                VStack(spacing: 0) {
                    VStack(alignment: .leading, spacing: 10) {
                        if flips, #available(iOS 17, *) { Flipper(board: board, side: side, on: field.words) }
                        headline(size: 42, over: 15).foregroundStyle(field.words)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(EdgeInsets(top: 14, leading: 18, bottom: 11, trailing: 18))
                    .background(field.fill)
                    list(paint, room: 4).padding(.horizontal, 18)
                }
            } else {
                HStack(spacing: 0) {
                    headline(size: 28, over: 13)
                        .foregroundStyle(field.words)
                        .padding(14)
                        .frame(width: 128)
                        .frame(maxHeight: .infinity, alignment: .bottomLeading)
                        .background(field.fill)
                    list(paint, room: 3).padding(.horizontal, 14).padding(.vertical, 4)
                }
            }
        }
    }

    private func headline(size: CGFloat, over: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(side == .tabs ? (tall ? board.total.over : board.total.overShort) : "Still up in the air")
                .font(.rubik(over, .medium))
                .lineLimit(2)
            Text(side == .tabs ? board.total.amount : waitingCount)
                .font(.rubik(size, .black))
                .tracking(-size / 30)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .privacySensitive(side == .tabs && board.lock.hideAmounts)
        }
    }

    private var waitingCount: String {
        board.waiting.isEmpty ? "Nothing" : "\(board.waiting.count) waiting"
    }

    @ViewBuilder private func list(_ paint: Paint, room: Int) -> some View {
        if rows.isEmpty {
            Text(side == .tabs ? "Nobody owes anybody. Beautiful." : "No open offers, nothing to answer.")
                .font(.rubik(14, .medium))
                .foregroundStyle(paint.quiet)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            // Better a line saying there's more than a row cut in half.
            let shown = rows.count > room ? room - 1 : rows.count
            VStack(spacing: 0) {
                ForEach(0..<shown, id: \.self) { index in
                    if index > 0 { paint.line.frame(height: 1) }
                    Link(destination: appLink(rows[index].path)) {
                        TabRow(row: rows[index], paint: paint, roomy: tall, hides: board.lock.hideAmounts)
                    }
                }
                if shown < rows.count {
                    paint.line.frame(height: 1)
                    Text("and \(rows.count - shown) more")
                        .font(.rubik(13, .medium))
                        .foregroundStyle(paint.quiet)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                }
                // A short list sits at the top instead of spreading out.
                ForEach(0..<max(0, room - rows.count), id: \.self) { _ in
                    Color.clear
                }
            }
        }
    }
}

struct TabRow: View {
    let row: Board.Row
    let paint: Paint
    let roomy: Bool
    let hides: Bool

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 1) {
                Text(row.title).font(.rubik(roomy ? 16 : 15)).foregroundStyle(paint.words)
                ViewThatFits(in: .horizontal) {
                    Text(row.detail)
                    Text(row.brief ?? row.detail)
                }
                .font(.rubik(roomy ? 13 : 12, .medium))
                .foregroundStyle(paint.quiet)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 1) {
                Text(row.amount)
                    .font(.rubik(roomy ? 18 : 16, .black))
                    .foregroundStyle(paint.amount(row.lean))
                    .privacySensitive(hides)
                Text(row.note)
                    .font(.rubik(roomy ? 13 : 12, row.mine == true ? .bold : .medium))
                    .foregroundStyle(row.mine == true ? paint.words : paint.quiet)
            }
            .layoutPriority(1)
        }
        .lineLimit(1)
        .frame(maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}

/// The whole tab in one number, and who's winning.
struct ScoreFace: View {
    let board: Board

    var body: some View {
        Painted(board: board) { paint in
            let field = paint.field(board.total.lean)
            VStack(alignment: .leading, spacing: 2) {
                Text(board.total.overShort).font(.rubik(14, .medium))
                Text(board.total.amount)
                    .font(.rubik(34, .black))
                    .tracking(-1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .privacySensitive(board.lock.hideAmounts)
                Spacer(minLength: 0)
                TugBar(share: board.total.share, paint: paint, lean: board.total.lean)
            }
            .foregroundStyle(field.words)
            .padding(15)
            .filled()
            .widgetBackground(field.fill)
        }
    }
}

/// Mine on the left, theirs on the right, whatever the field behind it.
struct TugBar: View {
    let share: Double
    let paint: Paint
    let lean: Board.Lean

    var body: some View {
        let mine = Color(hex: lean == .me ? paint.colors.go : paint.colors.me)
        let theirs = Color(hex: lean == .them ? paint.colors.go : paint.colors.them)
        GeometryReader { space in
            HStack(spacing: 0) {
                (paint.flat ? .white : mine).frame(width: space.size.width * share)
                paint.flat ? .white.opacity(0.3) : theirs
            }
        }
        .frame(height: 18)
        .clipShape(Capsule())
        .overlay(Capsule().strokeBorder(paint.flat ? .clear : Color.ink, lineWidth: 2.5))
        .accessibilityHidden(true)
    }
}

/// The next thing to answer.
struct MoveFace: View {
    let board: Board

    var body: some View {
        Painted(board: board) { paint in
            let field = paint.field(.even)
            VStack(alignment: .leading, spacing: 1) {
                if let next = board.waiting.first {
                    Text(next.title).font(.rubik(16))
                    Text(next.amount)
                        .font(.rubik(40, .black))
                        .tracking(-1.5)
                        .minimumScaleFactor(0.5)
                        .privacySensitive(board.lock.hideAmounts)
                    Text(next.note).font(.rubik(14, .medium))
                } else {
                    Text("All caught up").font(.rubik(22, .black)).lineLimit(2)
                    Text("Nobody's waiting").font(.rubik(14, .medium))
                }
            }
            .lineLimit(1)
            .foregroundStyle(field.words)
            .padding(15)
            .filled()
            .overlay(alignment: .bottomTrailing) {
                // Flattened to one color it's a blob.
                if !paint.flat {
                    Image("hands-\(board.colors.art)", bundle: .widgets)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 74)
                        .padding(9)
                        .accessibilityHidden(true)
                }
            }
            .widgetBackground(field.fill)
            .widgetURL(appLink(board.waiting.first?.path ?? "home"))
        }
    }
}

/// One friend's tab. Good for roommates.
struct FriendFace: View {
    let board: Board
    let friend: Board.Row?

    var body: some View {
        Painted(board: board) { paint in
            let field = paint.field(friend?.lean ?? .even)
            VStack(alignment: .leading, spacing: 1) {
                if let friend {
                    Text(friend.title).font(.rubik(20, .black))
                    Spacer(minLength: 0)
                    Text(friend.note.prefix(1).uppercased() + friend.note.dropFirst()).font(.rubik(14, .medium))
                    Text(friend.amount)
                        .font(.rubik(34, .black))
                        .tracking(-1.2)
                        .minimumScaleFactor(0.5)
                        .privacySensitive(board.lock.hideAmounts)
                    Text(friend.detail).font(.rubik(14, .medium))
                } else {
                    Text("Who?").font(.rubik(22, .black))
                    Text("Hold this down, then Edit Widget to pick a friend.")
                        .font(.rubik(14, .medium))
                        .lineLimit(4)
                }
            }
            .lineLimit(1)
            .foregroundStyle(field.words)
            .padding(15)
            .filled()
            .widgetBackground(field.fill)
            .widgetURL(appLink(friend?.path ?? "home"))
        }
    }
}

/// Straight to the camera, or straight to an offer.
struct ShortcutsFace: View {
    let board: Board
    /// The small one can only be tapped as a whole, so it does one thing.
    let wide: Bool

    var body: some View {
        Painted(board: board) { paint in
            let go = paint.field(.even)
            if wide {
                HStack(spacing: 10) {
                    Link(destination: appLink("scan")) {
                        label("Scan receipt", "doc.viewfinder", go.words)
                            .background(go.fill, in: RoundedRectangle(cornerRadius: 18))
                    }
                    Link(destination: appLink("deal/new")) {
                        label("New offer", "plus.bubble", .white)
                            .background(
                                paint.flat ? go.fill : Color(hex: paint.dark ? "#323c80" : "#141a3a"),
                                in: RoundedRectangle(cornerRadius: 18)
                            )
                    }
                }
                .padding(12)
                .widgetBackground(paint.paper)
            } else {
                label("Scan receipt", "doc.viewfinder", go.words)
                    .widgetBackground(go.fill)
                    .widgetURL(appLink("scan"))
            }
        }
    }

    private func label(_ words: String, _ symbol: String, _ color: Color) -> some View {
        VStack(alignment: .leading) {
            Image(systemName: symbol).font(.system(size: 30, weight: .bold)).accessibilityHidden(true)
            Spacer(minLength: 0)
            Text(words).font(.rubik(20, .black)).tracking(-0.4)
        }
        .foregroundStyle(color)
        .padding(16)
        .filled()
    }
}

/// Before the app has been opened.
struct EmptyFace: View {
    var body: some View {
        Text("Open the app once to get this going.")
            .font(.rubik(15))
            .foregroundStyle(Color.ink)
            .multilineTextAlignment(.center)
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .widgetBackground(Color(hex: "#d9f24b"))
    }
}

// MARK: The Lock Screen, where anyone can look

struct LockCircle: View {
    let board: Board

    var body: some View {
        Gauge(value: board.total.share) {
            Text("Tab")
        } currentValueLabel: {
            Text(board.lock.score ?? "Tab").font(.rubik(14)).minimumScaleFactor(0.6)
        }
        .gaugeStyle(.accessoryCircularCapacity)
        .accessibilityLabel(board.lock.line)
    }
}

struct LockWaiting: View {
    let board: Board

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(board.waiting.isEmpty ? "All caught up" : "\(board.waiting.count) waiting").font(.rubik(17))
            Text(board.lock.next ?? "Nobody's waiting on you").font(.rubik(14, .medium))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .widgetURL(appLink(board.waiting.first?.path ?? "home"))
    }
}

struct LockScan: View {
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "doc.viewfinder").font(.system(size: 26, weight: .semibold))
        }
        .accessibilityLabel("Scan receipt")
        .widgetURL(appLink("scan"))
    }
}
