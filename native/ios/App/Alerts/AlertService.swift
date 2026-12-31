import CloudKit
import UserNotifications

/// Finishes alerts from shared groups on their way in. iCloud can only say that
/// something happened in someone else's group, so this looks up what, and puts my
/// name for whoever did it in front. If that doesn't work, or takes too long, the
/// plain words go through.
final class AlertService: UNNotificationServiceExtension {
    private var deliver: ((UNNotificationContent) -> Void)?
    private var plain: UNNotificationContent?
    private var work: Task<Void, Never>?

    override func didReceive(
        _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        deliver = contentHandler
        plain = request.content
        work = Task { [weak self] in
            let better = await Self.finish(request.content)
            await MainActor.run { self?.done(with: better ?? request.content) }
        }
    }

    override func serviceExtensionTimeWillExpire() {
        work?.cancel()
        DispatchQueue.main.async { [self] in
            if let plain { done(with: plain) }
        }
    }

    /// Only the first answer goes through.
    @MainActor private func done(with content: UNNotificationContent) {
        deliver?(content)
        deliver = nil
    }

    private static func finish(_ content: UNNotificationContent) async -> UNNotificationContent? {
        guard let about = CKNotification(fromRemoteNotificationDictionary: content.userInfo),
              let brief = Brief.read(), let better = content.mutableCopy() as? UNMutableNotificationContent else { return nil }

        // In my own group, iCloud says where. Otherwise it's one of those I joined.
        let letter = (about as? CKQueryNotification)?.recordID
        let zone = letter?.zoneID ?? (about as? CKRecordZoneNotification)?.recordZoneID
        let groups = brief.groups.filter { group in
            if let zone { return group.room == zone.zoneName }
            return group.room.contains("|")
        }

        let found: [(Brief.Group, [CKRecord])] = await withTaskGroup(of: (Brief.Group, [CKRecord]).self) { each in
            for group in groups {
                each.addTask { (group, (try? await Cloud.changes(in: group.room, since: group.since).records) ?? []) }
            }
            return await each.reduce(into: []) { $0.append($1) }
        }
        let news = found.flatMap { group, records in
            records.compactMap { record -> (at: Date, id: CKRecord.ID, group: Brief.Group, news: GroupNews)? in
                guard let line = record["line"] as? String, let by = record.creatorUserRecordID?.recordName,
                      let words = GroupNews(line: line, lines: record["lines"] as? String, by: by, in: group) else { return nil }
                return (record.creationDate ?? .distantPast, record.recordID, group, words)
            }
        }
        guard let one = news.first(where: { $0.id == letter }) ?? news.max(by: { $0.at < $1.at }) else { return nil }

        better.title = one.group.name
        better.body = one.news.body
        better.threadIdentifier = one.group.room
        better.userInfo["path"] = one.group.path
        if !one.news.isAboutMe {
            better.interruptionLevel = .passive
            better.sound = nil
        }
        return better
    }
}
