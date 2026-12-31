import CloudKit

/// iCloud, for the app and for what finishes its alerts (Alerts/). They're two
/// programs, but the same person's iCloud.
enum Cloud {
    /// Made on first use: nobody who hasn't connected with a friend touches iCloud.
    static let container = CKContainer(
        identifier: Bundle.main.object(forInfoDictionaryKey: "CloudContainer") as? String ?? ""
    )
    static var mine: CKDatabase { container.privateCloudDatabase }
    static var theirs: CKDatabase { container.sharedCloudDatabase }

    /// A shared group's room: one of mine, or "name|owner" for one I joined.
    static func place(_ room: String) -> (database: CKDatabase, zone: CKRecordZone.ID) {
        let parts = room.split(separator: "|", maxSplits: 1).map(String.init)
        return parts.count == 2
            ? (theirs, CKRecordZone.ID(zoneName: parts[0], ownerName: parts[1]))
            : (mine, CKRecordZone.ID(zoneName: room))
    }

    /// Everything left in a room since a place `changes` gave earlier. Nothing gets
    /// changed there, only added, so this is what's new.
    static func changes(in room: String, since: String?) async throws -> (records: [CKRecord], since: String?) {
        let (database, zone) = place(room)
        var token = since.flatMap(token(from:))
        var records: [CKRecord] = []
        var more = true
        while more {
            do {
                let page = try await database.recordZoneChanges(inZoneWith: zone, since: token)
                for case .success(let change) in page.modificationResultsByID.values { records.append(change.record) }
                token = page.changeToken
                more = page.moreComing
            } catch let error as CKError where error.code == .changeTokenExpired && token != nil {
                // Been away too long to pick up where I was. From the start is fine.
                token = nil
                records = []
            }
        }
        return (records, token.flatMap(text(from:)))
    }

    private static func token(from text: String) -> CKServerChangeToken? {
        Data(base64Encoded: text).flatMap { try? NSKeyedUnarchiver.unarchivedObject(ofClass: CKServerChangeToken.self, from: $0) }
    }

    private static func text(from token: CKServerChangeToken) -> String? {
        try? NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: true).base64EncodedString()
    }
}
