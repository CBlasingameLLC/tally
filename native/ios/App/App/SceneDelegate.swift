import UIKit
import Capacitor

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
    }
}
