import XCTest
@testable import machete_native

final class AudioClockTests: XCTestCase {
    /// A clock whose "now" the test moves.
    private final class Now: @unchecked Sendable { var ms: Double = 1_000_000 }

    func testASecondOfAudioMapsBackToWhenItWasCaptured() {
        let now = Now()
        let clock = AudioClock(now: { now.ms })
        // Two 0.5 s buffers, each arriving as it ends.
        now.ms += 500; clock.fed(seconds: 0.5)
        now.ms += 500; clock.fed(seconds: 0.5)
        XCTAssertEqual(clock.seconds, 1.0)
        XCTAssertEqual(clock.wallMs(at: 0), 1_000_000)
        XCTAssertEqual(clock.wallMs(at: 0.75), 1_000_750)
    }

    func testAPauseIsNotInTheAnalyzersTimeButIsOnTheClock() {
        let now = Now()
        let clock = AudioClock(now: { now.ms })
        now.ms += 1_000; clock.fed(seconds: 1)
        // Paused 10 s: nothing fed. The analyzer's second 1.2 was heard 10 s after its second 0.9.
        now.ms += 10_000
        now.ms += 1_000; clock.fed(seconds: 1)
        XCTAssertEqual(clock.wallMs(at: 0.9), 1_000_900)
        XCTAssertEqual(clock.wallMs(at: 1.2), 1_011_200)
    }

    func testBeforeAnythingWasFedItIsNow() {
        let now = Now()
        XCTAssertEqual(AudioClock(now: { now.ms }).wallMs(at: 3), now.ms)
    }

    func testOldMarksAreDroppedAndTheNewestStillMap() {
        let now = Now()
        let clock = AudioClock(now: { now.ms })
        for _ in 0..<2_000 { now.ms += 1_000; clock.fed(seconds: 1) }
        XCTAssertEqual(clock.wallMs(at: 1_999), now.ms - 1_000)
        XCTAssertEqual(clock.wallMs(at: 1_999.5), now.ms - 500)
    }
}
