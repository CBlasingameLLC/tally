import Foundation

/// What the app leaves for alerts from groups: who's who, by my names for them, so
/// nobody can sign as someone else. Written by src/features/trips/brief.ts.
struct Brief: Decodable {
    struct Group: Decodable {
        /// Which page it is in the app.
        let path: String
        let room: String
        let name: String
        /// What everyone's phone calls me in this one.
        let me: String
        /// How far the app has read. Anything after it is news.
        let since: String?
        /// My name for each iCloud account in it.
        let people: [String: String]
    }

    let groups: [Group]

    static func read() -> Brief? {
        ChatBox.read("groups.json").flatMap { try? JSONDecoder().decode(Brief.self, from: Data($0.utf8)) }
    }
}

/// The words of one alert: "Gabe added Uber: $42. Your part is $14."
struct GroupNews: Equatable {
    let body: String
    /// Whether it changes anything for me. If not, it can wait quietly.
    let isAboutMe: Bool

    /// `line` is what whoever did it said to everyone, and `lines` is JSON with
    /// something better for the people it's about (src/lib/room.ts#entryWords).
    init?(line: String, lines: String?, by account: String, in group: Brief.Group) {
        let mine = lines.flatMap { try? JSONDecoder().decode([String: String].self, from: Data($0.utf8)) }?[group.me]
        let words = (mine ?? line).trimmingCharacters(in: .whitespacesAndNewlines).prefix(240)
        guard let first = words.first else { return nil }
        // Only people in the group count, and I know what to call all of them.
        guard let name = group.people[account] else { return nil }
        body = "\(name) \(first.lowercased())\(words.dropFirst())"
        isAboutMe = mine != nil
    }
}
