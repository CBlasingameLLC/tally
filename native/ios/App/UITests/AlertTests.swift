import XCTest

/// The words alerts from shared groups come out with. No app needed: the file is
/// built into the tests as well.
final class AlertTests: XCTestCase {
    private let cabo = Brief.Group(
        path: "group/3", room: "trip-abc|_gabe", name: "Cabo", me: "mine1234", since: nil,
        people: ["_gabe": "Gabe", "_sam": "Sam"]
    )

    func testSaysWhoAndWhatItMeansForMe() throws {
        let news = try XCTUnwrap(GroupNews(
            line: "Added Uber: $42.", lines: #"{"mine1234":"Added Uber: $42. Your part is $14."}"#, by: "_gabe", in: cabo
        ))
        XCTAssertEqual(news.body, "Gabe added Uber: $42. Your part is $14.")
        XCTAssertTrue(news.isAboutMe)
    }

    func testStaysQuietWhenItIsNotAboutMe() throws {
        let news = try XCTUnwrap(GroupNews(line: "Paid Gabe $20.", lines: #"{"other123":"Says they paid you $20."}"#, by: "_sam", in: cabo))
        XCTAssertEqual(news.body, "Sam paid Gabe $20.")
        XCTAssertFalse(news.isAboutMe)
    }

    func testSkipsStrangersAndNothing() {
        XCTAssertNil(GroupNews(line: "Added Gold: $900.", lines: nil, by: "_nobody", in: cabo))
        XCTAssertNil(GroupNews(line: "  ", lines: nil, by: "_gabe", in: cabo))
    }

    func testReadsWhatTheAppWrites() throws {
        let json = #"{"groups":[{"path":"group/3","room":"trip-abc|_gabe","name":"Cabo","me":"mine1234","people":{"_gabe":"Gabe"}}]}"#
        let brief = try JSONDecoder().decode(Brief.self, from: Data(json.utf8))
        XCTAssertEqual(brief.groups.first?.people["_gabe"], "Gabe")
        XCTAssertNil(brief.groups.first?.since)
    }
}
