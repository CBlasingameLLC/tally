import Capacitor
import UIKit

/// Capacitor's own screen, plus this app's plugin.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PhonePlugin())
        // Every page is a phone screen, not a web page that rubber-bands.
        webView?.scrollView.bounces = false
        // Swipe from the left edge to go back, like everywhere else on the phone.
        webView?.allowsBackForwardNavigationGestures = true
    }

    /// Follow a link that arrived while the app was running.
    func open(_ path: String) {
        guard let data = try? JSONEncoder().encode(path), let quoted = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.onOpen && window.onOpen(\(quoted))")
    }
}
