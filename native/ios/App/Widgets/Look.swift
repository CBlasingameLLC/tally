import SwiftUI
import WidgetKit

enum Rubik: String {
    case medium = "Rubik-Medium", bold = "Rubik-Bold", black = "Rubik-Black"
}

extension Font {
    /// Fixed, because a widget can't grow to make room.
    static func rubik(_ size: CGFloat, _ weight: Rubik = .bold) -> Font {
        .custom(weight.rawValue, fixedSize: size)
    }
}

extension Color {
    /// "#2340e0"
    init(hex: String) {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
        self.init(
            red: Double(value >> 16 & 0xff) / 255,
            green: Double(value >> 8 & 0xff) / 255,
            blue: Double(value & 0xff) / 255
        )
    }

    static let ink = Color(hex: "#141a3a")
    static let night = Color(hex: "#0d1130")
}

/// The colors for one widget, by palette, light or dark. When the Home Screen
/// is tinted or clear, iOS keeps only how solid each thing is, so a filled
/// panel would swallow the words on it.
struct Paint {
    let colors: Board.Colors
    let dark: Bool
    let flat: Bool

    var paper: Color { dark ? .night : .white }
    var words: Color { dark ? .white : .ink }
    var quiet: Color { dark ? Color(hex: "#b6bde0") : Color(hex: "#4f5776") }
    var line: Color { dark ? Color(hex: "#323a78") : Color(hex: "#dfe3f0") }

    /// A field of color, and the words that go on it.
    func field(_ lean: Board.Lean) -> (fill: Color, words: Color) {
        let fill: Color
        switch lean {
        case .me: fill = Color(hex: colors.me)
        case .them: fill = Color(hex: colors.them)
        case .even: fill = Color(hex: colors.go)
        }
        return (flat ? .white.opacity(0.12) : fill, lean == .me ? .white : .ink)
    }

    /// An amount on paper.
    func amount(_ lean: Board.Lean) -> Color {
        switch lean {
        case .me: return Color(hex: dark ? colors.meTint : colors.me)
        case .them: return Color(hex: dark ? colors.themLit : colors.themText)
        case .even: return words
        }
    }
}

/// Hands its content the right paint for where it's being shown.
struct Painted<Content: View>: View {
    let board: Board
    @ViewBuilder let content: (Paint) -> Content
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        content(Paint(colors: board.colors, dark: scheme == .dark, flat: mode != .fullColor))
    }
}

extension View {
    /// iOS 17 wants to know which part is the background, so it can take it away.
    /// Outside a widget (the UI tests) it would never be drawn.
    @ViewBuilder func widgetBackground(_ color: Color) -> some View {
        if #available(iOS 17, *), Bundle.main.bundleURL.pathExtension == "appex" {
            containerBackground(color, for: .widget)
        } else {
            background(color)
        }
    }

    func filled() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// The app decides which of these it will open (src/features/native.ts).
func appLink(_ path: String) -> URL {
    let scheme = Bundle.main.object(forInfoDictionaryKey: "AppScheme") as? String ?? "spitshake"
    return URL(string: "\(scheme)://\(path)")!
}
