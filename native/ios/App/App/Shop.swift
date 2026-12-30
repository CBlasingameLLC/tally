import StoreKit

/// Sells The Full Shake, the one thing there is to buy. Apple keeps the record
/// of who has it, so there's no account and no server.
@MainActor
enum Shop {
    private static let productId = Bundle.main.object(forInfoDictionaryKey: "UnlockProduct") as? String ?? ""

    struct Trouble: LocalizedError {
        let errorDescription: String?
    }

    /// Whether this Apple Account has bought it. Works offline.
    static func owned() async -> Bool {
        var found = false
        // Refunded ones aren't in here.
        for await entitlement in Transaction.currentEntitlements {
            if case .verified(let purchase) = entitlement, purchase.productID == productId { found = true }
        }
        note(found)
        return found
    }

    /// In the person's own currency.
    static func price() async throws -> String? {
        try await Product.products(for: [productId]).first?.displayPrice
    }

    static func buy() async throws -> String {
        guard let product = try await Product.products(for: [productId]).first else {
            throw Trouble(errorDescription: "The App Store doesn't have this right now. Try again later.")
        }
        switch try await product.purchase() {
        case .success(.verified(let purchase)):
            await purchase.finish()
            note(true)
            return "bought"
        case .success(.unverified):
            throw Trouble(errorDescription: "The App Store couldn't confirm that purchase. You can try Restore purchase.")
        case .pending:
            return "pending"
        case .userCancelled:
            return "cancelled"
        @unknown default:
            return "cancelled"
        }
    }

    static func restore() async throws -> Bool {
        do {
            try await AppStore.sync()
        } catch StoreKitError.userCancelled {
            // Backed out of signing in. What's already known still counts.
        }
        return await owned()
    }

    /// Hear about purchases that land on their own: a parent approved it, it was
    /// bought on another phone, or it was refunded.
    static func watch(_ changed: @escaping @MainActor (Bool) -> Void) {
        Task {
            for await update in Transaction.updates {
                guard case .verified(let purchase) = update else { continue }
                await purchase.finish()
                changed(await owned())
            }
        }
    }

    /// Leave word for the sticker drawer, which is a separate program.
    private static func note(_ owned: Bool) {
        try? ChatBox.write(owned ? "yes" : "no", to: "unlocked")
    }
}
