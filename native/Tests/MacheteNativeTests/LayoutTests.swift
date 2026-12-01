import CoreGraphics
import XCTest
@testable import machete_native

/// Two screens as on Fabri's desk, in AX coordinates: laptop (primary) on the left, LG 4K on the right.
private let laptop: Layout.Screen = (CGRect(x: 0, y: 0, width: 1512, height: 982), CGRect(x: 0, y: 33, width: 1512, height: 891))
private let lg: Layout.Screen = (CGRect(x: 1512, y: 0, width: 1920, height: 1080), CGRect(x: 1512, y: 0, width: 1920, height: 1080))
private let screens = [laptop, lg]

private let laptopLeft = CGRect(x: 0, y: 33, width: 756, height: 891)
private let laptopRight = CGRect(x: 756, y: 33, width: 756, height: 891)
private let lgLeft = CGRect(x: 1512, y: 0, width: 960, height: 1080)
private let lgRight = CGRect(x: 2472, y: 0, width: 960, height: 1080)

final class LayoutTests: XCTestCase {
    func testHalvesAndFullOnItsScreen() {
        let w = CGRect(x: 200, y: 100, width: 800, height: 600)
        XCTAssertEqual(Layout.target("left", window: w, screens: screens), laptopLeft)
        XCTAssertEqual(Layout.target("right", window: w, screens: screens), laptopRight)
        XCTAssertEqual(Layout.target("maximize", window: w, screens: screens), laptop.area)
    }

    func testLeftLeftAndRightRightCrossScreens() {
        XCTAssertEqual(Layout.target("right", window: laptopRight, screens: screens), lgLeft)
        XCTAssertEqual(Layout.target("right", window: lgLeft, screens: screens), lgRight)
        XCTAssertEqual(Layout.target("left", window: lgLeft, screens: screens), laptopRight)
        XCTAssertEqual(Layout.target("left", window: laptopRight, screens: screens), laptopLeft)
    }

    func testNoScreenFurtherStays() {
        XCTAssertEqual(Layout.target("left", window: laptopLeft, screens: screens), laptopLeft)
        XCTAssertEqual(Layout.target("right", window: lgRight, screens: screens), lgRight)
    }

    /// macOS keeps a window under the LG's menu bar (y 30) though its visible area starts at 0: still that half.
    func testClampedBelowMenuBarCountsAsThatHalf() {
        let clamped = CGRect(x: 1512, y: 30, width: 960, height: 1050)
        XCTAssertEqual(Layout.target("left", window: clamped, screens: screens), laptopRight)
        XCTAssertTrue(Layout.landed(clamped, on: lgLeft))
        XCTAssertFalse(Layout.landed(CGRect(x: 1512, y: 30, width: 960, height: 952), on: lgLeft))
    }

    /// The window from the bug report: half on each screen. It goes to the screen holding most of it.
    func testStraddlingWindowPicksTheScreenWithMostOfIt() {
        let straddling = CGRect(x: 756, y: 33, width: 1920, height: 891)
        XCTAssertEqual(Layout.target("maximize", window: straddling, screens: screens), lg.area)
        let mostlyLaptop = CGRect(x: 400, y: 33, width: 1300, height: 891)
        XCTAssertEqual(Layout.target("maximize", window: mostlyLaptop, screens: screens), laptop.area)
    }

    func testRightHalfToFullStaysOnItsScreen() {
        XCTAssertEqual(Layout.target("maximize", window: lgRight, screens: screens), lg.area)
        XCTAssertEqual(Layout.target("maximize", window: laptopRight, screens: screens), laptop.area)
    }
}
