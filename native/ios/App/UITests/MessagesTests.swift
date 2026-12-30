import XCTest

/// Drives the iMessage extension inside the real Messages app, then checks that
/// what happened there reached the app. A Simulator is one person, so this
/// covers sending; tests/chat.test.ts plays both sides.
final class MessagesTests: XCTestCase {
    private let app = XCUIApplication()
    private let messages = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")

    override func setUp() {
        continueAfterFailure = false
    }

    func testOfferMadeInMessagesReachesTheApp() {
        // Opening the app once is what adds it to Messages.
        app.launch()
        press(app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it'")).firstMatch, wait: 180)
        let name = app.label
        look("1-app")

        messages.launch()
        dismissIntroduction()
        press(messages.cells.firstMatch)
        press(messages.buttons["add"])
        let entry = messages.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).firstMatch
        if !entry.exists { messages.swipeUp() }
        press(entry)

        let page = messages.webViews
        type("Sam", into: page.textFields["Someone new"])
        press(page.buttons["Save"])
        look("3-start")
        press(page.buttons["Ask for some"])
        type("60", into: page.textFields.matching(NSPredicate(format: "label BEGINSWITH 'Amount'")).firstMatch)
        type("concert tickets", into: page.textFields["What for?"])
        press(messages.buttons["Done"])
        look("4-offer")
        press(page.buttons["Put it in the chat"])
        type("Alex", into: page.textFields["What should friends call you?"])
        press(page.buttons["Continue"])
        let send = messages.buttons.matching(NSPredicate(format: "identifier == 'sendButton' OR label == 'Send'")).firstMatch
        XCTAssertTrue(send.waitForExistence(timeout: 60), messages.debugDescription)
        look("5-ready")
        press(send)
        expect("Sent.", in: page.firstMatch)
        sleep(3)
        look("6-sent")
        press(messages.buttons["Petty"])
        sleep(2)
        look("6-stickers")

        app.launch()
        let offer = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Sam'")).firstMatch
        XCTAssertTrue(offer.waitForExistence(timeout: 120), app.debugDescription)
        look("7-in-the-app")
        press(offer)
        expect("It's in your chat in Messages", in: app.webViews.firstMatch)
        look("8-the-offer")
    }

    private func expect(_ words: String, in page: XCUIElement, line: UInt = #line) {
        let found = page.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 60), "Never said \(words)", line: line)
    }

    private func press(_ element: XCUIElement, wait: TimeInterval = 60, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: wait), "Nothing to press", line: line)
        if !element.isHittable, messages.webViews.firstMatch.exists {
            messages.webViews.firstMatch.swipeUp()
        }
        if element.isHittable {
            element.tap()
        } else {
            element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
    }

    private func type(_ text: String, into field: XCUIElement, line: UInt = #line) {
        press(field, line: line)
        // The extension grows to fit the keyboard, and typing early gets lost.
        XCTAssertTrue(messages.keyboards.firstMatch.waitForExistence(timeout: 30), "No keyboard", line: line)
        sleep(1)
        field.typeText(text)
    }

    private func dismissIntroduction() {
        let ok = messages.buttons["OK"]
        var wait: TimeInterval = 10
        while ok.waitForExistence(timeout: wait) {
            ok.tap()
            wait = 2
        }
        // Messages sometimes opens on a blank new message, over the list.
        let blank = messages.navigationBars["CKComposeChat"].buttons["Cancel"]
        if blank.exists { press(blank) }
    }

    private func look(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
