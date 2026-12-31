import Capacitor
import CloudKit
import UIKit

/// Puts the web app on screen. UIKit rather than Capacitor's SwiftUI template,
/// because SwiftUI ignores the status bar color a wrapped screen asks for, and
/// ours changes with every page.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = MainViewController()
        window.makeKeyAndVisible()
        self.window = window
        PhonePlugin.opened = connectionOptions.urlContexts.first.map { Self.path($0.url) }
            ?? connectionOptions.notificationResponse.flatMap(PhonePlugin.path(for:))
        if let invite = connectionOptions.cloudKitShareMetadata { Self.accept(invite) }
    }

    /// Only after iCloud has checked who someone is (Mailbox.join). They're asked to
    /// tap Connect again, which picks up from here.
    func windowScene(_ windowScene: UIWindowScene, userDidAcceptCloudKitShareWith invite: CKShare.Metadata) {
        Self.accept(invite)
    }

    private static func accept(_ invite: CKShare.Metadata) {
        CKContainer(identifier: invite.containerIdentifier).accept(invite) { _, error in
            if let error { NSLog("iCloud: \(error)") }
        }
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        guard let url = contexts.first?.url else { return }
        (window?.rootViewController as? MainViewController)?.open(Self.path(url))
    }

    /// spitshake://open/tab1-abc is the app's own open/tab1-abc. The web code
    /// decides which of those it will go to (src/features/native.ts).
    private static func path(_ url: URL) -> String {
        (url.host ?? "") + url.path
    }
}
