import Capacitor
import UIKit

/// Capacitor's own screen, plus this app's plugin.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PhonePlugin())
        // Every page is a phone screen, not a web page that rubber-bands.
        webView?.scrollView.bounces = false
    }
}
