import CoreText
import SwiftUI
import WidgetKit
import XCTest

/// Draws every widget, so there's something to look at, then puts a real one on
/// the Home Screen to see that it loads.
final class WidgetTests: XCTestCase {
    private let small = CGSize(width: 170, height: 170)
    private let medium = CGSize(width: 364, height: 170)
    private let large = CGSize(width: 364, height: 382)

    @MainActor func testEveryWidgetDraws() throws {
        for font in [Rubik.medium, .bold, .black] {
            let file = try XCTUnwrap(Bundle.widgets.url(forResource: font.rawValue, withExtension: "ttf"))
            CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
            XCTAssertNotNil(UIFont(name: font.rawValue, size: 12), font.rawValue)
        }
        let board = Board.sample
        try draw("flip-tabs", large) { ListFace(board: board, side: .tabs, tall: true, flips: true) }
        try draw("flip-waiting", large) { ListFace(board: board, side: .waiting, tall: true, flips: true) }
        try draw("tab-medium", medium) { ListFace(board: board, side: .tabs, tall: false) }
        try draw("waiting-medium", medium) { ListFace(board: board, side: .waiting, tall: false) }
        try draw("score", small) { ScoreFace(board: board) }
        try draw("move", small) { MoveFace(board: board) }
        try draw("friend", small) { FriendFace(board: board, friend: board.friends[1]) }
        try draw("friend-nobody", small) { FriendFace(board: board, friend: nil) }
        try draw("shortcuts-small", small) { ShortcutsFace(board: board, wide: false) }
        try draw("shortcuts-medium", medium) { ShortcutsFace(board: board, wide: true) }
        try draw("empty", small) { EmptyFace() }
        try draw("lock-waiting", CGSize(width: 172, height: 76)) { LockWaiting(board: board).padding(6) }
        try draw("lock-circle", CGSize(width: 76, height: 76)) { LockCircle(board: board) }
        try draw("lock-scan", CGSize(width: 76, height: 76)) { LockScan() }
    }

    @MainActor private func draw(_ name: String, _ size: CGSize, @ViewBuilder _ face: () -> some View) throws {
        for scheme in [ColorScheme.light, .dark] {
            let renderer = ImageRenderer(
                content: face()
                    .frame(width: size.width, height: size.height)
                    .background(scheme == .dark ? Color.night : .white)
                    .clipShape(RoundedRectangle(cornerRadius: 26))
                    .environment(\.colorScheme, scheme)
            )
            renderer.scale = 3
            let picture = XCTAttachment(image: try XCTUnwrap(renderer.uiImage))
            picture.name = "widget-\(name)-\(scheme == .dark ? "dark" : "light")"
            picture.lifetime = .keepAlways
            add(picture)
        }
    }

    /// Through the real widget gallery, like anyone would.
    @MainActor func testAddingOneToTheHomeScreen() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        // The welcome only shows if no test before this one opened the app.
        let ready = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Got it' OR label == 'Split a bill'")).firstMatch
        XCTAssertTrue(ready.waitForExistence(timeout: 120))
        if ready.label != "Split a bill" { ready.tap() }
        let name = app.label
        sleep(3)

        XCUIDevice.shared.press(.home)
        let icon = home.icons[name].firstMatch
        if !icon.waitForExistence(timeout: 20) { home.swipeLeft() }
        XCTAssertTrue(icon.waitForExistence(timeout: 20), home.debugDescription)
        let row = home.cells.matching(NSPredicate(format: "label == %@", name)).firstMatch
        // iOS takes several minutes after an install to learn which widgets an app
        // has, and the gallery only looks when it opens. So open it until it knows.
        let deadline = Date().addingTimeInterval(420)
        while true {
            if !home.buttons["Edit"].waitForExistence(timeout: 5) {
                icon.press(forDuration: 1.5)
                look("home-1-menu")
                press(home.buttons["Edit Home Screen"])
            }
            press(home.buttons["Edit"])
            press(home.buttons["Add Widget"])
            let search = home.searchFields.firstMatch
            press(search)
            search.typeText(name)
            if row.waitForExistence(timeout: 20) || Date() > deadline { break }
            look("home-2-not-yet")
            XCUIDevice.shared.press(.home)
            sleep(3)
        }
        look("home-2-gallery")
        press(row)
        sleep(3)
        look("home-3-first")
        press(home.buttons.matching(NSPredicate(format: "label ENDSWITH 'Add Widget'")).firstMatch)
        press(home.buttons["Done"])
        sleep(4)
        look("home-4-added")
        keep(home.debugDescription, "home-tree")
    }

    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    private func press(_ element: XCUIElement, line: UInt = #line) {
        if !element.waitForExistence(timeout: 30) {
            look("missing")
            XCTFail(home.debugDescription, line: line)
        }
        // The gallery says its rows can't be tapped, though a finger can.
        if element.isHittable {
            element.tap()
        } else {
            element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
    }

    private func look(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func keep(_ words: String, _ name: String) {
        let text = XCTAttachment(string: words)
        text.name = name
        text.lifetime = .keepAlways
        add(text)
    }
}
