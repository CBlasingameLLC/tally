import CloudKit
import XCTest

/// Starts an invite on a phone that isn't signed in to iCloud, which is as far
/// as a Simulator goes: it proves the app can reach iCloud and says what's
/// wrong in words. The rest takes two people's phones (docs/app-store.md).
///
/// Tests run in alphabetical order on one Simulator, and MessagesTests needs the
/// app as it is on the first launch, so this has to come after it.
final class PairingTests: XCTestCase {
    private let app = XCUIApplication()

    func testConnectingNeedsICloud() throws {
        continueAfterFailure = false
        app.launch()
        let page = app.webViews
        let welcome = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it'")).firstMatch
        // Usually a test before this one got past it. Waiting out the full time for it
        // leaves the app idle for minutes, and the Simulator can stop drawing.
        let ready = page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it' OR label == 'Split a bill'")).firstMatch
        XCTAssertTrue(ready.waitForExistence(timeout: 120), app.debugDescription)
        if welcome.waitForExistence(timeout: 5) { welcome.tap() }

        press(page.buttons["Add something"])
        press(page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Add a friend'")).firstMatch)
        let name = page.textFields["Name"]
        press(name)
        name.typeText("Zoe\n")

        press(page.buttons["Invite Zoe"])
        let trouble = page.staticTexts.matching(NSPredicate(format: "label CONTAINS 'iCloud'")).firstMatch
        XCTAssertTrue(trouble.waitForExistence(timeout: 60), app.debugDescription)
        look("connect-1-no-icloud")
    }

    /// Mailbox.swift asks for this by name, so the compiler can't check it.
    func testICloudHasOneTimeLinks() {
        XCTAssertTrue(CKShare.instancesRespond(to: NSSelectorFromString("oneTimeURLForParticipantID:")))
    }

    private func press(_ element: XCUIElement, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 60), app.debugDescription, line: line)
        element.tap()
    }

    private func look(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
