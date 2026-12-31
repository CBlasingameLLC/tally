import Foundation

/// The folder the app shares with its iMessage extension and its widgets.
/// They're programs that can't see each other's data, so the app leaves a
/// snapshot of who's who for one and a board to draw for the other, and the
/// iMessage extension leaves events for the app to play back.
///
/// It's all JSON written by the web code (src/lib/chat.ts, src/lib/board.ts).
/// Swift only looks inside the board.
enum ChatBox {
    private static var folder: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    private static func inbox() throws -> URL {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        let inbox = folder.appendingPathComponent("inbox", isDirectory: true)
        try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
        return inbox
    }

    static func read(_ name: String) -> String? {
        guard let folder else { return nil }
        return try? String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8)
    }

    static func write(_ text: String, to name: String) throws {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        try Data(text.utf8).write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// One file each, named so that sorting by name puts the oldest first.
    static func add(events: [String]) throws {
        let inbox = try inbox()
        let now = Int(Date().timeIntervalSince1970 * 1000)
        for (index, event) in events.enumerated() {
            let name = String(format: "%015d-%03d-%@.json", now, index, UUID().uuidString)
            try Data(event.utf8).write(to: inbox.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }

    static func events() -> [(file: String, json: String)] {
        guard let inbox = try? inbox(),
              let names = try? FileManager.default.contentsOfDirectory(atPath: inbox.path) else { return [] }
        return names.filter { $0.hasSuffix(".json") }.sorted().compactMap { name in
            guard let json = try? String(contentsOf: inbox.appendingPathComponent(name), encoding: .utf8) else { return nil }
            return (name, json)
        }
    }

    static func remove(files: [String]) {
        guard let inbox = try? inbox() else { return }
        for file in files where !file.contains("/") {
            try? FileManager.default.removeItem(at: inbox.appendingPathComponent(file))
        }
    }
}
