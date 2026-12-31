import CloudKit
import UIKit

/// Where groups we all share live: a zone in the iCloud of whoever started it,
/// shared with everyone in the group, each let in by a link that works for one
/// person. Everyone writes there and everyone reads. Nothing left in a room is
/// ever changed, so there's nothing to fight over, and iCloud marks each letter
/// with who left it and when.
///
/// What the letters mean, and what each person is allowed to say, is the web
/// code's business (src/features/trips/shared.ts, src/lib/room.ts).
enum Rooms {
    /// What people do, which sets off alerts, and housekeeping, which doesn't.
    private static let news = "Entry", quiet = "Fact"

    private static let needsNewer = Mailbox.Trouble(
        "Sharing a group takes iOS 18. If a friend in it has that, they can start it and invite you."
    )

    static func open(_ room: String, name: String) async throws {
        guard #available(iOS 18.0, *) else { throw needsNewer }
        try await Mailbox.signedIn()
        let zone = CKRecordZone(zoneName: room)
        let share = CKShare(recordZoneID: zone.zoneID)
        share[CKShare.SystemFieldKey.title] = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String
        do {
            _ = try await Cloud.mine.save(zone)
            let (saved, _) = try await Cloud.mine.modifyRecords(saving: [share], deleting: [])
            _ = try saved[share.recordID]?.get()
            await Mailbox.watch(room, name: name, for: news, orElse: "Something new in the group.")
        } catch {
            _ = try? await Cloud.mine.deleteRecordZone(withID: zone.zoneID)
            throw Mailbox.words(for: error)
        }
    }

    /// Makes a link that lets one person in. `guest` is how to find them again.
    static func letIn(to room: String) async throws -> (link: URL, guest: String) {
        guard #available(iOS 18.0, *) else { throw needsNewer }
        try await Mailbox.signedIn()
        do {
            let share = try await share(of: room)
            let guest = CKShare.Participant.oneTimeURLParticipant()
            guest.permission = .readWrite
            share.addParticipant(guest)
            let (saved, _) = try await Cloud.mine.modifyRecords(saving: [share], deleting: [])
            guard let made = try saved[share.recordID]?.get() as? CKShare,
                  let link = Mailbox.oneTimeLink(to: made, for: guest.participantID)
            else { throw Mailbox.Trouble("iCloud didn't make the invite. Try again.") }
            return (link, guest.participantID)
        } catch {
            throw Mailbox.words(for: error)
        }
    }

    static func shutOut(_ guest: String, of room: String) async throws {
        guard #available(iOS 18.0, *) else { throw needsNewer }
        do {
            let share = try await share(of: room)
            guard let them = share.participants.first(where: { $0.participantID == guest }) else { return }
            share.removeParticipant(them)
            let (saved, _) = try await Cloud.mine.modifyRecords(saving: [share], deleting: [])
            _ = try saved[share.recordID]?.get()
        } catch {
            throw Mailbox.words(for: error)
        }
    }

    private static func share(of room: String) async throws -> CKShare {
        let id = CKRecord.ID(recordName: CKRecordNameZoneWideShare, zoneID: CKRecordZone.ID(zoneName: room))
        guard let share = try await Cloud.mine.record(for: id) as? CKShare else {
            throw Mailbox.Trouble("That group isn't shared anymore.")
        }
        return share
    }

    /// Throws out a room of mine, or leaves someone else's.
    static func close(_ room: String) async throws {
        let (database, zone) = Cloud.place(room)
        do {
            if database == Cloud.mine {
                await Mailbox.unwatch(room)
                _ = try await database.deleteRecordZone(withID: zone)
            } else {
                // Deleting a share that isn't mine only takes me out of it.
                _ = try await database.deleteRecord(withID: CKRecord.ID(recordName: CKRecordNameZoneWideShare, zoneID: zone))
            }
        } catch {
            if !Mailbox.isGone(error) { throw Mailbox.words(for: error) }
        }
    }

    // MARK: Letters

    struct Letter {
        let key, code: String
        /// What an alert says, for everyone and, as JSON, for some in particular.
        var line, lines: String?
    }

    /// Resolves to when each was left, or nothing if there's no such room anymore.
    static func post(_ letters: [Letter], to room: String) async throws -> [String: Date]? {
        try await Mailbox.signedIn()
        let time = await Mailbox.MoreTime()
        defer { Task { await time.end() } }
        let (database, zone) = Cloud.place(room)
        let records = letters.map { letter in
            let id = CKRecord.ID(recordName: letter.key, zoneID: zone)
            let record = CKRecord(recordType: letter.line == nil ? quiet : news, recordID: id)
            record["code"] = letter.code
            if let line = letter.line { record["line"] = line }
            if let lines = letter.lines { record["lines"] = lines }
            return record
        }
        do {
            let (saved, _) = try await database.modifyRecords(
                saving: records, deleting: [], savePolicy: .ifServerRecordUnchanged, atomically: false
            )
            var left: [String: Date] = [:]
            for (id, result) in saved {
                switch result {
                case .success(let record):
                    left[id.recordName] = record.creationDate ?? .now
                case .failure(let error):
                    // It made it last time, and the answer didn't.
                    guard let there = (error as? CKError)?.serverRecord else { throw error }
                    left[id.recordName] = there.creationDate ?? .now
                }
            }
            return left
        } catch {
            if Mailbox.isGone(error) { return nil }
            if database != Cloud.mine, (error as? CKError)?.code == .quotaExceeded {
                throw Mailbox.Trouble("The iCloud storage of whoever started this group is full.")
            }
            throw Mailbox.words(for: error)
        }
    }

    struct Page {
        struct Found { let key, code, by: String; let at: Date }
        let room: String
        var letters: [Found] = []
        var since: String?
        var gone = false
    }

    static func read(_ rooms: [(room: String, name: String, since: String?)]) async throws -> [Page] {
        try await Mailbox.signedIn()
        await UIApplication.shared.registerForRemoteNotifications()
        let me = try? await Cloud.container.userRecordID().recordName
        var pages: [Page] = []
        for (room, name, since) in rooms {
            do {
                let (records, next) = try await Cloud.changes(in: room, since: since)
                var page = Page(room: room, since: next)
                for record in records where [news, quiet].contains(record.recordType) {
                    guard let code = record["code"] as? String, !code.isEmpty,
                          let author = record.creatorUserRecordID?.recordName, let at = record.creationDate else { continue }
                    let mine = author == CKCurrentUserDefaultName || author == me
                    page.letters.append(.init(key: record.recordID.recordName, code: code, by: mine ? "me" : author, at: at))
                }
                pages.append(page)
                if room.contains("|") {
                    await watchTheirs()
                } else {
                    await Mailbox.watch(room, name: name, for: news, orElse: "Something new in the group.")
                }
            } catch {
                guard Mailbox.isGone(error) else { throw Mailbox.words(for: error) }
                pages.append(Page(room: room, gone: true))
            }
        }
        return pages
    }

    // MARK: Alerts

    /// In someone else's room, iCloud will only say that something happened. What it
    /// was gets filled in on the way to the Lock Screen (Alerts/).
    private static func watchTheirs() async {
        let id = "groups"
        guard Mailbox.watching[id] == nil else { return }
        let words = CKSubscription.NotificationInfo()
        words.alertBody = "Something new in one of your groups."
        words.soundName = "default"
        words.shouldSendMutableContent = true
        let any = CKDatabaseSubscription(subscriptionID: id)
        any.recordType = news
        any.notificationInfo = words
        do {
            _ = try await Cloud.theirs.save(any)
            Mailbox.watching[id] = id
        } catch {
            NSLog("No alerts for groups: \(error)")
        }
    }
}
