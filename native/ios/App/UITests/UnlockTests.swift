import StoreKitTest
import XCTest

/// Buys The Full Shake from the pretend App Store (Unlock.storekit), then uses
/// what it unlocks.
final class UnlockTests: XCTestCase {
    private let app = XCUIApplication()

    func testBuyingUnlocksTheColors() throws {
        continueAfterFailure = false
        let store = try SKTestSession(configurationFileNamed: "Unlock")
        store.resetToDefaultState()
        store.clearTransactions()
        store.disableDialogs = true

        app.launch()
        let page = app.webViews
        let welcome = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it'")).firstMatch
        if welcome.waitForExistence(timeout: 120) { welcome.tap() }
        press(page.links["Settings"])
        press(page.links["The Full Shake"])
        press(page.buttons["Diner"])
        look("unlock-1-trying-on")

        let buy = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Get it for'")).firstMatch
        // Some Simulators can't reach the pretend store from the command line.
        // https://developer.apple.com/forums/thread/826971
        try XCTSkipUnless(buy.waitForExistence(timeout: 60), "This Simulator has no pretend App Store")
        press(buy)
        XCTAssertTrue(page.staticTexts["It's yours"].waitForExistence(timeout: 60), app.debugDescription)
        look("unlock-2-bought")

        // It's remembered, colors and all.
        app.terminate()
        app.launch()
        press(page.links["Settings"], wait: 120)
        XCTAssertTrue(page.staticTexts["Matching app icon"].waitForExistence(timeout: 30))
        XCTAssertFalse(page.links["The Full Shake"].exists)
        look("unlock-3-settings")
    }

    private func press(_ element: XCUIElement, wait: TimeInterval = 60, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: wait), app.debugDescription, line: line)
        var tries = 0
        while !element.isHittable, tries < 4 {
            app.webViews.firstMatch.swipeUp()
            tries += 1
        }
        element.tap()
    }

    private func look(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
