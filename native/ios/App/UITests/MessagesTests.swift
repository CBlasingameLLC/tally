import XCTest

final class MessagesTests: XCTestCase {
    private let messages = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")

    private func look(_ name: String, tree: Bool = true) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
        if tree { print("=== TREE \(name)\n\(messages.debugDescription)\n=== END \(name)") }
    }

    @discardableResult
    private func tap(_ element: XCUIElement, _ name: String) -> Bool {
        let there = element.waitForExistence(timeout: 5)
        print("=== STEP \(name): \(there)")
        if there { element.tap() }
        return there
    }

    func testExplore() {
        XCUIApplication().launch()
        sleep(3)
        look("0-app", tree: false)
        messages.launch()
        sleep(3)
        look("1-messages")
        tap(messages.buttons["Continue"], "continue")
        tap(messages.cells.firstMatch, "first chat")
        sleep(2)
        look("2-chat")
        for label in ["Show app drawer", "Apps", "Add", "add", "More", "plus", "Add attachment"] where messages.buttons[label].exists {
            tap(messages.buttons[label], label)
            break
        }
        sleep(2)
        look("3-drawer")
        messages.swipeUp()
        sleep(1)
        look("4-drawer-more")
        tap(messages.descendants(matching: .any)["Tally"].firstMatch, "Tally")
        sleep(5)
        look("5-extension")
    }
}
