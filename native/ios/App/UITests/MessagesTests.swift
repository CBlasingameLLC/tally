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
    private func tap(_ element: XCUIElement, _ name: String, wait: TimeInterval = 4) -> Bool {
        let there = element.waitForExistence(timeout: wait)
        print("=== STEP \(name): exists \(there) hittable \(there && element.isHittable)")
        guard there else { return false }
        if element.isHittable { element.tap() } else { element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
        return true
    }

    func testExplore() {
        XCUIApplication().launch()
        sleep(8)
        look("0-app", tree: false)
        messages.launch()
        for page in 1...4 where !tap(messages.buttons["OK"], "intro \(page)", wait: page == 1 ? 10 : 2) { break }
        sleep(1)
        tap(messages.cells.firstMatch, "first chat")
        sleep(3)
        look("2-chat")
        let plus = messages.buttons.matching(NSPredicate(format: "label IN %@ OR identifier CONTAINS[c] 'plus'", ["Add", "add", "Apps", "More", "Show app drawer", "Open app drawer"])).firstMatch
        tap(plus, "plus")
        sleep(2)
        look("3-drawer")
        let tally = messages.descendants(matching: .any).matching(NSPredicate(format: "label == 'Tally'")).firstMatch
        if !tally.exists {
            messages.swipeUp()
            tap(messages.buttons["More"], "more", wait: 2)
            sleep(1)
            look("4-drawer-more")
        }
        tap(tally, "Tally")
        sleep(8)
        look("5-extension")
        let name = messages.webViews.textFields.firstMatch
        if tap(name, "name field") {
            sleep(2)
            look("6-typing")
        }
    }
}
