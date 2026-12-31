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
        // Usually a test before this one got past it. Waiting out the full time for it
        // leaves the app idle for minutes, and the Simulator can stop drawing.
        let ready = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it' OR label == 'Split a bill'")).firstMatch
        XCTAssertTrue(ready.waitForExistence(timeout: 120), app.debugDescription)
        if welcome.waitForExistence(timeout: 5) { welcome.tap() }
        press(page.links["Settings"])
        press(page.links["The Full Shake"])
        press(page.switches["Diner"])
        look("unlock-1-trying-on")

        let buy = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Get it for'")).firstMatch
        // Some Simulators can't reach the pretend store from the command line.
        // https://developer.apple.com/forums/thread/826971
        try XCTSkipUnless(buy.waitForExistence(timeout: 60), "This Simulator has no pretend App Store")
        press(buy)
        expect("It's yours", in: page)
        look("unlock-2-bought")

        // It's remembered, colors and all.
        app.terminate()
        app.launch()
        press(page.links["Settings"], wait: 120)
        expect("Matching app icon", in: page)
        XCTAssertFalse(page.links["The Full Shake"].exists)
        look("unlock-3-settings")
    }

    private func expect(_ words: String, in page: XCUIElementQuery, line: UInt = #line) {
        let found = page.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", words)).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 60), app.debugDescription, line: line)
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
