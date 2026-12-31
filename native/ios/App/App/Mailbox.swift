import CloudKit
import UIKit
import UserNotifications

/// How connected friends reach each other: iCloud. Every friend gets a zone of
/// mine, an "inbox", shared with them alone. They write into it and I read it
/// and clear it out. They do the same for me, so each of us writes only into the
/// other's.
///
/// One inbox per friend, because anyone let into a zone can read all of it. Mine
/// to own rather than ours to share, because only the owner can have alerts that
/// say what came in.
///
/// What's in a letter, and what it's allowed to do, is the web code's business
/// (src/features/mail.ts). This only carries it.
enum Mailbox {
    /// Friendly words for the person, since these end up on the screen.
    struct Trouble: LocalizedError {
        let errorDescription: String?
        init(_ words: String) { errorDescription = words }
    }

    private static let kind = "Letter"

    private static var container: CKContainer { Cloud.container }
    private static var mine: CKDatabase { Cloud.mine }
    private static var theirs: CKDatabase { Cloud.theirs }

    // MARK: Connecting

    /// Makes an inbox and resolves to the link that lets one friend write to it.
    /// An invite travels in the open, so it has to be the kind that works for
    /// one person only. The one sent back goes through the friend's own inbox,
    /// where nobody else can see it.
    static func open(_ inbox: String, name: String, invite: Bool) async throws -> URL {
        try await signedIn()
        let share = CKShare(recordZoneID: CKRecordZone.ID(zoneName: inbox))
        share[CKShare.SystemFieldKey.title] = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String
        if #available(iOS 18.0, *) {
            let guest = CKShare.Participant.oneTimeURLParticipant()
            guest.permission = .readWrite
            share.addParticipant(guest)
        } else if invite {
            throw Trouble("Starting an invite takes iOS 18. If your friend has it, ask them to invite you instead.")
        } else {
            share.publicPermission = .readWrite
        }
        do {
            _ = try await mine.save(CKRecordZone(zoneName: inbox))
            let (saved, _) = try await mine.modifyRecords(saving: [share], deleting: [])
            guard let made = try saved[share.recordID]?.get() as? CKShare, let link = link(to: made) else {
                throw Trouble("iCloud didn't make the invite. Try again.")
            }
            await watch(inbox, name: name, for: kind, orElse: "Sent you something.")
            return link
        } catch {
            _ = try? await mine.deleteRecordZone(withID: CKRecordZone.ID(zoneName: inbox))
            throw words(for: error)
        }
    }

    private static func link(to share: CKShare) -> URL? {
        guard share.publicPermission == .none else { return share.url }
        guard #available(iOS 18.0, *) else { return nil }
        return share.participants.lazy.filter { $0.role != .owner }
            .compactMap { oneTimeLink(to: share, for: $0.participantID) }.first
    }

    /// The same as share.oneTimeURL(for:), which Swift only offers from iOS 26. The
    /// call itself has been there since 18.
    @available(iOS 18.0, *)
    static func oneTimeLink(to share: CKShare, for guest: String) -> URL? {
        let oneTimeURL = NSSelectorFromString("oneTimeURLForParticipantID:")
        guard share.responds(to: oneTimeURL) else { return nil }
        return share.perform(oneTimeURL, with: guest)?.takeUnretainedValue() as? URL
    }

    /// Takes up a friend's link. Resolves to where to write to them.
    static func join(_ link: URL) async throws -> String {
        try await signedIn()
        do {
            let invite = try await container.shareMetadata(for: link)
            // The link came from outside. It has to be one of this app's.
            guard invite.containerIdentifier == container.containerIdentifier else {
                throw Trouble("That invite isn't for this app.")
            }
            if invite.participantStatus != .accepted {
                _ = try await container.accept(invite)
            }
            let zone = invite.share.recordID.zoneID
            return "\(zone.zoneName)|\(zone.ownerName)"
        } catch {
            if code(error) == .participantMayNeedVerification {
                // iCloud wants to see for itself who this is.
                await UIApplication.shared.open(link)
                throw Trouble("Do what iCloud asks, then come back and try again.")
            }
            throw isGone(error) ? Trouble("That invite's been used, or it was taken back. Ask for a new one.") : words(for: error)
        }
    }

    /// What `join` said, as a zone.
    private static func zone(_ outbox: String) -> CKRecordZone.ID? {
        let parts = outbox.split(separator: "|", maxSplits: 1).map(String.init)
        return parts.count == 2 ? CKRecordZone.ID(zoneName: parts[0], ownerName: parts[1]) : nil
    }

    /// Throws out an inbox of mine, and leaves one of theirs.
    static func close(inbox: String?, outbox: String?) async throws {
        if let inbox {
            await unwatch(inbox)
            do {
                _ = try await mine.deleteRecordZone(withID: CKRecordZone.ID(zoneName: inbox))
            } catch {
                if !isGone(error) { throw words(for: error) }
            }
        }
        if let outbox, let zone = zone(outbox) {
            // Deleting a share that isn't mine only takes me out of it.
            _ = try? await theirs.deleteRecord(withID: CKRecord.ID(recordName: CKRecordNameZoneWideShare, zoneID: zone))
        }
    }

    // MARK: Letters

    /// Resolves to false when their inbox isn't there anymore.
    static func send(to outbox: String, code: String, line: String) async throws -> Bool {
        guard let zone = zone(outbox) else { return false }
        try await signedIn()
        let time = await MoreTime()
        defer { Task { await time.end() } }
        let new = CKRecord(recordType: kind, recordID: CKRecord.ID(recordName: UUID().uuidString, zoneID: zone))
        new["code"] = code
        new["line"] = line
        do {
            _ = try await theirs.save(new)
            return true
        } catch {
            if isGone(error) { return false }
            if (error as? CKError)?.code == .quotaExceeded {
                throw Trouble("Their iCloud storage is full. Send it as a link instead.")
            }
            throw words(for: error)
        }
    }

    /// Leaving the app is what sends the last thing you did, so this keeps it going
    /// until that's through.
    @MainActor final class MoreTime {
        private var id = UIBackgroundTaskIdentifier.invalid

        init() {
            id = UIApplication.shared.beginBackgroundTask { [weak self] in
                MainActor.assumeIsolated { self?.end() }
            }
        }

        func end() {
            UIApplication.shared.endBackgroundTask(id)
            id = .invalid
        }
    }

    struct Letter {
        let uid, inbox, code: String
        let at: Date
    }

    /// Everything waiting, oldest first, and which inboxes aren't there anymore.
    static func read(_ inboxes: [(inbox: String, name: String)]) async throws -> (letters: [Letter], gone: [String]) {
        try await signedIn()
        // Every time the app opens, as Apple asks. It doesn't ask the person anything.
        await UIApplication.shared.registerForRemoteNotifications()
        var letters: [Letter] = []
        var gone: [String] = []
        for (inbox, name) in inboxes {
            do {
                var since: CKServerChangeToken?
                var more = true
                while more {
                    let page = try await mine.recordZoneChanges(inZoneWith: CKRecordZone.ID(zoneName: inbox), since: since)
                    for case .success(let change) in page.modificationResultsByID.values {
                        let record = change.record
                        guard record.recordType == kind, let code = record["code"] as? String, !code.isEmpty else { continue }
                        letters.append(Letter(
                            uid: record.recordID.recordName, inbox: inbox, code: code, at: record.creationDate ?? .now
                        ))
                    }
                    since = page.changeToken
                    more = page.moreComing
                }
                await watch(inbox, name: name, for: kind, orElse: "Sent you something.")
            } catch {
                guard isGone(error) else { throw words(for: error) }
                gone.append(inbox)
            }
        }
        return (letters.sorted { $0.at < $1.at }, gone)
    }

    static func clear(_ uids: [String], from inbox: String) async throws {
        let zone = CKRecordZone.ID(zoneName: inbox)
        _ = try await mine.modifyRecords(saving: [], deleting: uids.map { CKRecord.ID(recordName: $0, zoneID: zone) })
    }

    // MARK: Alerts

    /// Which places set off alerts, and the name each is under.
    static var watching: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: "watching") as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: "watching") }
    }

    static func unwatch(_ place: String) async {
        watching[place] = nil
        _ = try? await mine.deleteSubscription(withID: place)
    }

    /// Asks iCloud for an alert whenever something lands in a zone of mine. The title
    /// is my name for it, set here, so nobody can sign as someone else. The words
    /// under it come with the letter, and in a group they get a name put in front on
    /// the way in (Alerts/). If it doesn't work, the next read tries again.
    static func watch(_ place: String, name: String, for kind: String, orElse plainWords: String) async {
        guard watching[place] != name else { return }
        let zone = CKRecordZone.ID(zoneName: place)
        #if DEBUG
        // While in development, iCloud learns what a letter looks like from the first
        // one it sees, and has to before it can watch for them. An empty one is
        // skipped by whoever reads it.
        let sample = CKRecord(recordType: kind, recordID: CKRecord.ID(recordName: "sample", zoneID: zone))
        sample["code"] = ""
        sample["line"] = ""
        if kind != Self.kind { sample["lines"] = "" }
        if (try? await mine.save(sample)) != nil { _ = try? await mine.deleteRecord(withID: sample.recordID) }
        #endif

        // One that's already there can't be changed, only replaced.
        _ = try? await mine.deleteSubscription(withID: place)
        let words = CKSubscription.NotificationInfo()
        words.title = name
        words.alertLocalizationKey = "LETTER"
        words.alertLocalizationArgs = ["line"]
        words.soundName = "default"
        words.shouldSendMutableContent = kind != Self.kind
        let each = CKQuerySubscription(
            recordType: kind, predicate: NSPredicate(value: true), subscriptionID: place, options: .firesOnRecordCreation
        )
        each.zoneID = zone
        each.notificationInfo = words
        do {
            _ = try await mine.save(each)
        } catch {
            NSLog("No alerts with words here: \(error)")
            // Plainer, but it still says who.
            let plain = CKSubscription.NotificationInfo()
            plain.title = name
            plain.alertBody = plainWords
            plain.soundName = "default"
            plain.shouldSendMutableContent = words.shouldSendMutableContent
            let any = CKRecordZoneSubscription(zoneID: zone, subscriptionID: place)
            any.recordType = kind
            any.notificationInfo = plain
            guard (try? await mine.save(any)) != nil else { return }
        }
        watching[place] = name
    }

    static func alerts() async -> String {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: return "unasked"
        case .denied: return "off"
        default: return "on"
        }
    }

    /// Asks once. After a no, only the Settings app can change it, so go there.
    @MainActor static func askForAlerts() async {
        switch await alerts() {
        case "unasked":
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        case "off":
            if let settings = URL(string: UIApplication.openNotificationSettingsURLString) {
                await UIApplication.shared.open(settings)
            }
        default: break
        }
        UIApplication.shared.registerForRemoteNotifications()
    }

    /// Where to go for what an alert is about: a letter, or a group.
    static func path(in alert: UNNotification) -> String? {
        let more = alert.request.content.userInfo
        if let path = more["path"] as? String { return path }
        guard let about = CKNotification(fromRemoteNotificationDictionary: more) else { return nil }
        guard let letter = (about as? CKQueryNotification)?.recordID else { return "groups" }
        return letter.zoneID.zoneName.hasPrefix("trip-") ? "groups" : "mail/\(letter.recordName)"
    }

    // MARK: Trouble

    static func signedIn() async throws {
        let status: CKAccountStatus
        do { status = try await container.accountStatus() } catch { throw words(for: error) }
        switch status {
        case .available: return
        case .noAccount: throw Trouble("This uses iCloud. Sign in to it in the Settings app, then try again.")
        case .restricted: throw Trouble("iCloud is turned off for this phone, so this won't work here.")
        default: throw Trouble("iCloud isn't ready. Open the Settings app and check your Apple Account, then try again.")
        }
    }

    /// iCloud wraps some errors in others.
    private static func code(_ error: Error) -> CKError.Code? {
        guard let error = error as? CKError else { return nil }
        if error.code == .partialFailure, let inner = error.partialErrorsByItemID?.values.first as? CKError { return inner.code }
        return error.code
    }

    static func isGone(_ error: Error) -> Bool {
        switch code(error) {
        case .zoneNotFound, .userDeletedZone, .unknownItem, .permissionFailure: return true
        default: return false
        }
    }

    static func words(for error: Error) -> Error {
        if error is Trouble { return error }
        NSLog("iCloud: \(error)")
        switch code(error) {
        case .networkUnavailable, .networkFailure: return Trouble("There's no connection right now. Try again in a bit.")
        case .quotaExceeded: return Trouble("Your iCloud storage is full, so there's no room for this.")
        case .notAuthenticated: return Trouble("Sign in to iCloud in the Settings app, then try again.")
        default: return Trouble("iCloud didn't go for that. Try again in a bit.")
        }
    }
}
