import SwiftUI
import Capacitor

/// Capacitor's own screen, plus this app's plugin.
final class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PhonePlugin())
        // Every page is a phone screen, not a web page that rubber-bands.
        webView?.scrollView.bounces = false
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        MainViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
