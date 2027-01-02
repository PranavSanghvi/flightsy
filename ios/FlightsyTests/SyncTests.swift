import XCTest
@testable import Flightsy

/// A stand-in for Supabase: sign-in tokens that expire and work once, and one flights table per person.
final class FakeServer: URLProtocol {
    static var rows: [String: [String: [String: Any]]] = [:], offline = false, expired: Set<String> = [], refresh = "r0", revoked = false, issued = 0, writes = 0, refreshes = 0
    static var beforeReply: (() -> Void)?
    static var apple: [String: String] = [:], codes: [String] = [], appleDown = false, deleted: [String] = []
    static func reset() { rows = [:]; offline = false; expired = []; refresh = "r0"; revoked = false; issued = 0; writes = 0; refreshes = 0; beforeReply = nil; apple = [:]; codes = []; appleDown = false; deleted = [] }
    override class func canInit(with r: URLRequest) -> Bool { r.url?.host == "fake.test" }
    override class func canonicalRequest(for r: URLRequest) -> URLRequest { r }
    override func stopLoading() {}

    private var body: Any? {
        guard let s = request.httpBodyStream else { return nil }
        s.open(); defer { s.close() }; var d = Data(), b = [UInt8](repeating: 0, count: 4096)
        while case let n = s.read(&b, maxLength: b.count), n > 0 { d.append(contentsOf: b[..<n]) }
        return try? JSONSerialization.jsonObject(with: d)
    }
    private func reply(_ status: Int, _ json: Any) {
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: json)); client?.urlProtocolDidFinishLoading(self)
    }
    override func startLoading() {
        if Self.offline { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)); return }
        let q = Dictionary((URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { a, _ in a })
        let me = String((request.value(forHTTPHeaderField: "Authorization")?.dropFirst(7) ?? "").split(separator: "-").first ?? "")
        switch request.url!.path {
        case "/auth/v1/token":
            let b = body as? [String: String] ?? [:]
            let user = b["auth_code"] ?? "alice"
            if q["grant_type"] == "refresh_token" { Self.refreshes += 1; guard b["refresh_token"] == Self.refresh, !Self.revoked else { return reply(400, ["msg": "Invalid Refresh Token"]) } }
            else if q["grant_type"] == "id_token" { guard b["provider"] == "apple", b["id_token"]?.hasSuffix(Cloud.scrambled(b["nonce"] ?? "")) == true else { return reply(400, ["msg": "Nonces mismatch"]) } }
            else if b["code_verifier"]?.isEmpty != false { return reply(400, ["msg": "no verifier"]) }
            Self.issued += 1; Self.refresh = "r\(Self.issued)"
            reply(200, ["access_token": "\(user)-\(Self.issued)", "refresh_token": Self.refresh, "expires_in": 3600, "user": ["id": user, "email": "\(user)@example.com"]])
        case "/auth/v1/logout": reply(200, [:])
        case "/auth/v1/user": reply(200, ["identities": [["provider": "google", "identity_data": ["sub": "g"]]] + (Self.apple[me].map { [["provider": "apple", "identity_data": ["sub": $0]]] } ?? [])])
        case "/functions/v1/apple-revoke": if Self.appleDown { return reply(502, ["message": "no"]) }; Self.codes.append((body as? [String: String])?["code"] ?? ""); reply(200, ["done": true])
        case "/rest/v1/rpc/delete_my_account": Self.deleted.append(me); Self.rows[me] = nil; reply(200, [:])
        case "/rest/v1/flights":
            let token = String(request.value(forHTTPHeaderField: "Authorization")?.dropFirst(7) ?? ""); guard !token.isEmpty, !Self.expired.contains(token) else { return reply(401, ["message": "JWT expired"]) }
            var mine = Self.rows[me] ?? [:]
            switch request.httpMethod {
            case "POST":
                Self.writes += 1; let ignore = request.value(forHTTPHeaderField: "Prefer")?.contains("ignore") == true
                for r in body as? [[String: Any]] ?? [] { let id = r["id"] as! String; XCTAssertEqual(r["user_id"] as? String, me); if !ignore || mine[id] == nil { mine[id] = r } }
                Self.rows[me] = mine; Self.beforeReply?(); Self.beforeReply = nil; reply(201, [])
            case "DELETE": mine[String(q["id"]!.dropFirst(3))] = nil; Self.rows[me] = mine; reply(200, [])
            default: let all = mine.values.sorted { ($0["id"] as! String) < ($1["id"] as! String) }, from = Int(q["offset"]!)!; reply(200, Array(all.dropFirst(from).prefix(1000)))
            }
        default: reply(404, ["message": "no"])
        }
    }
}

@MainActor final class SyncTests: XCTestCase {
    var cloud: Cloud!, folder: URL!
    override func setUp() async throws {
        URLProtocol.registerClass(FakeServer.self); FakeServer.reset()
        folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        cloud = Cloud(url: "https://fake.test", key: "k"); await cloud.signOut()
    }
    func flight(_ id: String, _ from: String = "JFK", _ to: String = "LHR", number: String = "BA178", date: String = "2024-01-02") -> Flight { Flight(id: id, date: date, airline: "British Airways", number: number, from: from, to: to) }
    func newLog() async -> Log { let l = Log(cloud: cloud, folder: folder); try? await Task.sleep(for: .milliseconds(50)); return l }
    func signIn(_ log: Log, _ who: String = "alice") async throws -> Int { let n = log.signedIn(as: try await cloud.finish(URL(string: "flightsy://auth?code=\(who)")!, verifier: Cloud.verifier())); await log.refreshAndWait(); return n }
    func server(_ who: String = "alice") -> Set<String> { Set((FakeServer.rows[who] ?? [:]).keys) }
    func onServer(_ f: Flight, _ who: String = "alice") { FakeServer.rows[who, default: [:]][f.id] = ["id": f.id, "date": f.date, "airline": f.airline, "operator": "", "number": f.number, "origin": f.from, "destination": f.to, "time": "", "note": f.note, "needs_check": false] }

    func testFlightsAddedBeforeSigningInMoveIntoTheAccountWithoutReplacingAnything() async throws {
        var web = flight("same"); web.note = "from the website"; onServer(web); onServer(flight("web"))
        let log = await newLog(); log.put([flight("same"), flight("phone")])
        let moved = try await signIn(log)
        XCTAssertEqual(moved, 2); XCTAssertEqual(server(), ["same", "web", "phone"]); XCTAssertEqual(Set(log.flights.map(\.id)), server()); XCTAssertEqual(log.waiting, 0)
        XCTAssertEqual(log.flights.first { $0.id == "same" }?.note, "from the website"); XCTAssertEqual(log.sync, .idle)
    }
    func testDeletingCancelsAppleSignInFirst() async throws {
        struct Stopped: Error {}
        // Google only: Apple is never asked.
        onServer(flight("a")); let log = await newLog(); _ = try await signIn(log)
        var clean = try await log.deleteAccount { _ in XCTFail("asked Apple"); return nil }
        XCTAssertTrue(clean); XCTAssertEqual(FakeServer.deleted, ["alice"]); XCTAssertFalse(log.signedIn); XCTAssertTrue(log.flights.isEmpty)
        // Apple: closing Apple's sheet keeps the account.
        FakeServer.apple["bob"] = "001.bob"; onServer(flight("b"), "bob"); _ = try await signIn(log, "bob")
        do { _ = try await log.deleteAccount { _ in throw Stopped() }; XCTFail("went ahead") } catch is Stopped {}
        XCTAssertEqual(FakeServer.deleted, ["alice"]); XCTAssertTrue(log.signedIn); XCTAssertEqual(server("bob"), ["b"])
        // Apple: the code goes to the server, then the account goes.
        clean = try await log.deleteAccount { XCTAssertEqual($0, "001.bob"); return "code" }
        XCTAssertTrue(clean); XCTAssertEqual(FakeServer.codes, ["code"]); XCTAssertEqual(FakeServer.deleted, ["alice", "bob"])
        // Apple is down or gives no code: the account still goes, and the person is told.
        FakeServer.appleDown = true; _ = try await signIn(log, "bob"); clean = try await log.deleteAccount { _ in "code" }; XCTAssertFalse(clean)
        _ = try await signIn(log, "bob"); clean = try await log.deleteAccount { _ in nil }; XCTAssertFalse(clean); XCTAssertEqual(FakeServer.deleted.count, 4)
    }
    func testChangesGoBothWays() async throws {
        onServer(flight("a")); let log = await newLog(); _ = try await signIn(log)
        log.put([flight("b")]); await log.refreshAndWait(); XCTAssertEqual(server(), ["a", "b"])
        FakeServer.rows["alice"]?["a"] = nil; onServer(flight("c")); await log.refreshAndWait()
        XCTAssertEqual(Set(log.flights.map(\.id)), ["b", "c"])
        log.remove(log.flights.first { $0.id == "b" }!); await log.refreshAndWait(); XCTAssertEqual(server(), ["c"])
    }
    func testOfflineChangesWaitSurviveARestartAndThenSync() async throws {
        onServer(flight("a")); onServer(flight("b")); var log = await newLog(); _ = try await signIn(log)
        FakeServer.offline = true
        var a = log.flights.first { $0.id == "a" }!; a.note = "window seat"; log.put([a, flight("new")]); log.remove(log.flights.first { $0.id == "b" }!); await log.refreshAndWait()
        XCTAssertEqual(log.waiting, 3); guard case .waiting = log.sync else { return XCTFail("\(log.sync)") }
        log = await newLog(); XCTAssertEqual(Set(log.flights.map(\.id)), ["a", "new"]); XCTAssertTrue(log.signedIn)
        FakeServer.offline = false; await log.refreshAndWait()
        XCTAssertEqual(server(), ["a", "new"]); XCTAssertEqual(FakeServer.rows["alice"]?["a"]?["note"] as? String, "window seat"); XCTAssertEqual(log.waiting, 0)
    }
    func testAnEditMadeWhileSendingIsNotLost() async throws {
        let log = await newLog(); _ = try await signIn(log)
        var later = flight("a"); later.note = "second"
        FakeServer.beforeReply = { let done = DispatchSemaphore(value: 0); Task { @MainActor in log.put([later]); done.signal() }; done.wait() }
        log.put([flight("a")]); await log.refreshAndWait(); await log.refreshAndWait()
        XCTAssertEqual(FakeServer.rows["alice"]?["a"]?["note"] as? String, "second"); XCTAssertEqual(log.flights.first?.note, "second"); XCTAssertEqual(log.waiting, 0)
    }
    func testAnExpiredTokenIsRenewedOnce() async throws {
        let log = await newLog(); _ = try await signIn(log); FakeServer.expired = ["alice-1"]
        log.put([flight("a")]); await log.refreshAndWait()
        XCTAssertEqual(server(), ["a"]); XCTAssertEqual(FakeServer.refreshes, 1); XCTAssertEqual(log.sync, .idle)
    }
    func testAnEndedSessionKeepsFlightsAndSyncsAfterSigningInAgain() async throws {
        onServer(flight("a")); let log = await newLog(); _ = try await signIn(log); FakeServer.expired = ["alice-1"]; FakeServer.revoked = true
        log.put([flight("b")]); await log.refreshAndWait()
        XCTAssertEqual(log.sync, .expired); XCTAssertEqual(log.flights.count, 2); XCTAssertEqual(log.waiting, 1)
        FakeServer.revoked = false; let moved = try await signIn(log); XCTAssertEqual(moved, 0); XCTAssertEqual(server(), ["a", "b"])
    }
    func testOnePersonsFlightsNeverReachAnotherAccount() async throws {
        onServer(flight("a")); let log = await newLog(); _ = try await signIn(log); await log.signOut(); XCTAssertTrue(log.flights.isEmpty)
        _ = try await signIn(log, "bob"); XCTAssertTrue(server("bob").isEmpty); XCTAssertTrue(log.flights.isEmpty)
        FakeServer.expired = ["bob-2"]; FakeServer.revoked = true; log.put([flight("bobs")]); await log.refreshAndWait(); FakeServer.revoked = false
        _ = try await signIn(log); XCTAssertEqual(server(), ["a"]); XCTAssertEqual(log.flights.map(\.id), ["a"])
    }
    func testSigningInWithApple() async throws {
        onServer(flight("a")); let log = await newLog(); log.put([flight("phone")]); let nonce = Cloud.verifier()
        do { _ = try await cloud.apple(token: "signed-" + Cloud.scrambled("other"), nonce: nonce); XCTFail("took a token meant for someone else") } catch { XCTAssertEqual((error as? CloudError)?.status, 400) }
        let moved = log.signedIn(as: try await cloud.apple(token: "signed-" + Cloud.scrambled(nonce), nonce: nonce)); XCTAssertEqual(moved, 1); await log.refreshAndWait()
        XCTAssertEqual(server(), ["a", "phone"]); XCTAssertEqual(Set(log.flights.map(\.id)), ["a", "phone"])
    }
    func testManyFlightsLoadAndSaveInPages() async throws {
        let log = await newLog(); log.put((0..<2345).map { flight("f\($0)") }); _ = try await signIn(log)
        XCTAssertEqual(server().count, 2345); XCTAssertEqual(FakeServer.writes, 12)
        let other = Log(cloud: cloud, folder: folder.appendingPathComponent("two")); try await Task.sleep(for: .milliseconds(50)); _ = try await signIn(other); XCTAssertEqual(other.flights.count, 2345)
    }
}
