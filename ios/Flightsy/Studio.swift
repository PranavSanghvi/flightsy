import AVFoundation
import SwiftUI
import WebKit

/// Makes the shared videos, pictures and links with the website's own code (window.studio in web/app.js), running in a
/// web view that is on screen but too faint to see. The page draws each frame and Film writes them to a video. Nothing is loaded from the internet.
@MainActor final class Studio: NSObject, WKURLSchemeHandler, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    static let scheme = "flightsy-studio"
    private(set) var view: WKWebView!
    private var progress: (Double) -> Void = { _ in }, film: Film?, opened: CheckedContinuation<Void, Error>?, state = 0 // 0 opening, 1 ready, 2 failed
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("share-" + UUID().uuidString)

    override init() {
        super.init()
        let c = WKWebViewConfiguration(); c.setURLSchemeHandler(self, forURLScheme: Self.scheme); c.websiteDataStore = .nonPersistent(); c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.addUserScript(WKUserScript(source: "window.FLIGHTSY_APP = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.addUserScript(WKUserScript(source: "document.body.inert = true", injectionTime: .atDocumentEnd, forMainFrameOnly: true)) // keeps VoiceOver out of it
        c.userContentController.add(Weak(self), name: "studio"); c.userContentController.addScriptMessageHandler(Weak(self), contentWorld: .page, name: "frame")
        view = WKWebView(frame: CGRect(x: 0, y: 0, width: 360, height: 640), configuration: c); view.navigationDelegate = self; view.isUserInteractionEnabled = false; view.accessibilityElementsHidden = true
        let files = FileManager.default // anything left from a time the app was closed while sharing goes first
        for old in (try? files.contentsOfDirectory(at: files.temporaryDirectory, includingPropertiesForKeys: nil)) ?? [] where old.lastPathComponent.hasPrefix("share-") { try? files.removeItem(at: old) }
        try? files.createDirectory(at: folder, withIntermediateDirectories: true)
        view.load(URLRequest(url: URL(string: "\(Self.scheme)://app/flightsy/index.html")!))
    }
    func close() {
        view.evaluateJavaScript("studio.stop()"); film?.cancel(); film = nil
        try? FileManager.default.removeItem(at: folder)
    }

    // MARK: making things

    func picture(_ list: [Flight], _ look: Look, km: Bool) async throws -> URL {
        guard let s = try await run("picture", list, look, km) as? String, let d = Data(base64Encoded: s), !d.isEmpty else { throw URLError(.cannotCreateFile) }
        let url = folder.appendingPathComponent("flightsy.jpg"); try d.write(to: url); return url
    }
    func video(_ list: [Flight], _ look: Look, km: Bool, progress: @escaping (Double) -> Void) async throws -> URL {
        let film = try Film(url: folder.appendingPathComponent("flightsy.mp4")); self.film = film; self.progress = progress
        defer { if self.film === film { self.film = nil }; self.progress = { _ in } }
        guard try await run("video", list, look, km) as? Bool == true else { film.cancel(); throw URLError(.cancelled) }
        return try await film.finish()
    }
    func link(_ list: [Flight], site: String) async throws -> URL {
        guard let s = try await run("link", list, .live, false, site: site) as? String, let u = URL(string: s) else { throw URLError(.badURL) }
        return u
    }

    private func run(_ what: String, _ list: [Flight], _ look: Look, _ km: Bool, site: String = "") async throws -> Any? {
        if state == 0 { try await withCheckedThrowingContinuation { opened = $0 } }
        guard state == 1 else { throw URLError(.cannotLoadFromNetwork) }
        let flights = list.map { ["id": $0.id, "date": $0.date, "from": $0.from, "to": $0.to, "airline": $0.airline, "number": $0.number, "time": $0.time] }
        return try await view.callAsyncJavaScript("return await studio.\(what)(o)", arguments: ["o": ["list": flights, "look": look.rawValue.lowercased(), "km": km, "site": site] as [String: Any]], contentWorld: .page)
    }

    // MARK: the page

    private func settle(_ e: Error?) { state = e == nil ? 1 : 2; if let e { opened?.resume(throwing: e) } else { opened?.resume() }; opened = nil }
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) { settle(nil) }
    func webView(_ v: WKWebView, didFail n: WKNavigation!, withError e: Error) { settle(e) }
    func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { settle(e) }
    func webViewWebContentProcessDidTerminate(_ v: WKWebView) { settle(URLError(.cancelled)) }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let b = m.body as? [String: Any] else { return }
        if let p = b["progress"] as? Double { progress(p) }
    }
    /// One frame of the video. The reply asks the page for the next.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard let film, let s = m.body as? String else { return reply(nil, "stopped") }
        Task { do { try await film.add(s); reply(true, nil) } catch { reply(nil, error.localizedDescription) } }
    }

    /// Serves the website's files from inside the app. The page gets no server address and may load nothing else.
    func webView(_ v: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.path.hasPrefix("/flightsy/") else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
        let name = String(url.path.dropFirst(10)), types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "jpg": "image/jpeg", "png": "image/png"]
        guard !name.contains(".."), let type = types[url.pathExtension], let data = name == "config.js" ? Data("window.APP_CONFIG = {};".utf8) : try? Data(contentsOf: Shared.file(name)) else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
        let own = "\(Self.scheme): blob: data:"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": "\(data.count)", "Content-Security-Policy": "default-src \(own); style-src \(own) 'unsafe-inline'"])!)
        task.didReceive(data); task.didFinish()
    }
    func webView(_ v: WKWebView, stop task: WKURLSchemeTask) {}

    /// Web views hold on to whoever listens to them; this keeps that from holding the studio.
    private final class Weak: NSObject, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
        weak var to: Studio?
        init(_ s: Studio) { to = s }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { to?.userContentController(c, didReceive: m) }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler r: @escaping (Any?, String?) -> Void) { if let to { to.userContentController(c, didReceive: m, replyHandler: r) } else { r(nil, "stopped") } }
    }
}

/// Writes pictures into an H.264 video, 30 a second.
actor Film {
    private let writer: AVAssetWriter, input: AVAssetWriterInput, pixels: AVAssetWriterInputPixelBufferAdaptor, url: URL
    private var n: Int64 = 0
    private static let width = 1080, height = 1920

    init(url: URL) throws {
        try? FileManager.default.removeItem(at: url); self.url = url
        writer = try AVAssetWriter(outputURL: url, fileType: .mp4); writer.shouldOptimizeForNetworkUse = true
        input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: Self.width, AVVideoHeightKey: Self.height,
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 8_000_000, AVVideoExpectedSourceFrameRateKey: 30, AVVideoMaxKeyFrameIntervalKey: 60, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel] as [String: Any],
            AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]])
        input.expectsMediaDataInRealTime = false
        pixels = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: Self.width, kCVPixelBufferHeightKey as String: Self.height])
        writer.add(input); guard writer.startWriting() else { throw writer.error ?? URLError(.cannotCreateFile) }
        writer.startSession(atSourceTime: .zero)
    }

    func add(_ jpeg: String) async throws {
        guard let d = Data(base64Encoded: jpeg), let image = UIImage(data: d)?.cgImage, let pool = pixels.pixelBufferPool else { throw writer.error ?? URLError(.cannotDecodeContentData) }
        while !input.isReadyForMoreMediaData { guard writer.status == .writing else { throw writer.error ?? URLError(.cancelled) }; try await Task.sleep(for: .milliseconds(4)) }
        guard writer.status == .writing else { throw writer.error ?? URLError(.cancelled) }
        var made: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made); guard let made else { throw URLError(.cannotCreateFile) }
        CVPixelBufferLockBaseAddress(made, []); defer { CVPixelBufferUnlockBaseAddress(made, []) }
        CGContext(data: CVPixelBufferGetBaseAddress(made), width: Self.width, height: Self.height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(made), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)?.draw(image, in: CGRect(x: 0, y: 0, width: Self.width, height: Self.height))
        guard pixels.append(made, withPresentationTime: CMTime(value: n, timescale: 30)) else { throw writer.error ?? URLError(.cannotCreateFile) }
        n += 1
    }
    func finish() async throws -> URL {
        input.markAsFinished(); await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? URLError(.cannotCreateFile) }
        return url
    }
    nonisolated func cancel() { Task { await stop() } }
    private func stop() { if writer.status == .writing { writer.cancelWriting() } }
}

struct StudioView: UIViewRepresentable {
    let studio: Studio
    func makeUIView(context: Context) -> WKWebView { studio.view }
    func updateUIView(_ v: WKWebView, context: Context) {}
}
