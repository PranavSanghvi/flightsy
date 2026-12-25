import AVFoundation
import WebKit
import XCTest
@testable import Flightsy

/// The shared picture, video and link, made for real by the website's code inside the app.
@MainActor final class StudioTests: XCTestCase {
    private var window: UIWindow!, studio: Studio!
    override func setUp() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        studio = Studio(); window = UIWindow(windowScene: scene); window.addSubview(studio.view); window.isHidden = false
    }
    override func tearDown() async throws { studio.close(); window.isHidden = true }

    func testPictureAndLink() async throws {
        let file = try await studio.picture(Shared.sample, .live, km: false), image = try XCTUnwrap(UIImage(contentsOfFile: file.path)?.cgImage)
        XCTAssertEqual([image.width, image.height], [1080, 1920])
        let link = try await studio.link(Shared.sample, site: "https://example.com/flightsy")
        XCTAssertTrue(link.absoluteString.hasPrefix("https://example.com/flightsy#m=")); XCTAssertLessThan(link.absoluteString.count, 2000)
    }
    func testVideo() async throws {
        var last = 0.0; let start = Date(), url = try await studio.video(Array(Shared.sample.prefix(1)), .live, km: false) { XCTAssertGreaterThanOrEqual($0, last); last = $0 }
        let v = AVURLAsset(url: url), seconds = try await v.load(.duration).seconds, track = try await v.loadTracks(withMediaType: .video).first, size = try await track?.load(.naturalSize)
        print("VIDEO \(seconds) s made in \(Date().timeIntervalSince(start)) s, \((try Data(contentsOf: url)).count) bytes")
        XCTAssertEqual(size, CGSize(width: 1080, height: 1920)); XCTAssertGreaterThan(seconds, 5); XCTAssertEqual(last, 1, accuracy: 0.001)
    }
    func testClosingStopsAVideo() async throws {
        let made = Task { try await studio.video(Shared.sample, .live, km: false) { _ in } }
        try await Task.sleep(for: .seconds(2)); studio.close()
        do { _ = try await made.value; XCTFail("kept going") } catch {}
    }
}
