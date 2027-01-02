import AuthenticationServices
import CryptoKit
import Foundation
import Security

struct Session: Codable { var access, refresh: String; var expires: Date; var id, email: String }

struct CloudError: LocalizedError {
    let status: Int, message: String
    var errorDescription: String? { message }
    /// Sending the same thing again will not help.
    var refused: Bool { (400..<500).contains(status) && ![401, 408, 429].contains(status) }
}

/// Talks to the website's Supabase project: Google and Apple sign-in, and the same `flights` table.
actor Cloud {
    static let callback = "flightsy"
    private let base: URL, key: String
    private(set) var session: Session?
    private var renewing: Task<Session, Error>?

    init?(url: String?, key: String?) {
        guard let url, let key, !key.isEmpty, let base = URL(string: url), base.host != nil else { return nil }
        self.base = base; self.key = key; session = Keychain.read()
    }

    // MARK: signing in

    static func verifier() -> String { Data((0..<48).map { _ in UInt8.random(in: 0...255) }).urlSafe }

    nonisolated func signInPage(_ verifier: String) -> URL {
        var c = URLComponents(url: base.appendingPathComponent("auth/v1/authorize"), resolvingAgainstBaseURL: false)!
        c.queryItems = [.init(name: "provider", value: "google"), .init(name: "redirect_to", value: "\(Self.callback)://auth"),
                        .init(name: "code_challenge", value: Data(SHA256.hash(data: Data(verifier.utf8))).urlSafe), .init(name: "code_challenge_method", value: "s256")]
        return c.url!
    }

    func finish(_ back: URL, verifier: String) async throws -> Session {
        let q = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard let code = q.first(where: { $0.name == "code" })?.value else {
            throw CloudError(status: 400, message: q.first { $0.name == "error_description" }?.value ?? "Google did not finish signing you in. Try again.")
        }
        let s = try await token("pkce", ["auth_code": code, "code_verifier": verifier])
        keep(s); return s
    }

    /// Apple signs a token that holds a scrambled copy of `nonce`; the server checks it against the real one.
    func apple(token: String, nonce: String) async throws -> Session {
        let s = try await self.token("id_token", ["provider": "apple", "id_token": token, "nonce": nonce])
        keep(s); return s
    }
    static func scrambled(_ nonce: String) -> String { SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined() }

    func signOut() async {
        if let s = session { _ = try? await call("POST", "auth/v1/logout", [.init(name: "scope", value: "local")], bearer: s.access) }
        keep(nil)
    }

    func deleteAccount() async throws { _ = try await signed("POST", "rest/v1/rpc/delete_my_account", body: Data("{}".utf8)); keep(nil) }

    /// Apple's name for this person, if they have signed in with Apple.
    func appleUser() async throws -> String? {
        struct Reply: Decodable { struct Identity: Decodable { struct Info: Decodable { let sub: String? }; let provider: String; let identity_data: Info? }; let identities: [Identity]? }
        return try JSONDecoder().decode(Reply.self, from: try await signed("GET", "auth/v1/user")).identities?.first { $0.provider == "apple" }?.identity_data?.sub
    }
    /// Cancels their Sign in with Apple, using a code Apple just gave the app. See supabase/functions/apple-revoke.
    func cancelApple(_ code: String) async -> Bool {
        guard let body = try? JSONEncoder().encode(["code": code]) else { return false }
        return (try? await signed("POST", "functions/v1/apple-revoke", body: body)) != nil
    }

    private func keep(_ s: Session?) { session = s; renewing = nil; Keychain.write(s) }

    private func token(_ grant: String, _ body: [String: String]) async throws -> Session {
        struct Reply: Decodable { struct User: Decodable { let id: String; let email: String? }; let access_token, refresh_token: String; let expires_in: Double; let user: User }
        let r = try JSONDecoder().decode(Reply.self, from: try await call("POST", "auth/v1/token", [.init(name: "grant_type", value: grant)], body: try JSONEncoder().encode(body)))
        return Session(access: r.access_token, refresh: r.refresh_token, expires: Date().addingTimeInterval(r.expires_in), id: r.user.id, email: r.user.email ?? "")
    }

    /// A refresh token works once, so everyone who needs a new one shares the same request.
    private func fresh(force: Bool = false) async throws -> Session {
        guard let s = session else { throw CloudError(status: 401, message: "Sign in again to sync.") }
        if !force, s.expires.timeIntervalSinceNow > 60 { return s }
        if let renewing { return try await renewing.value }
        let t = Task { try await token("refresh_token", ["refresh_token": s.refresh]) }
        renewing = t
        do { let n = try await t.value; if session?.id == n.id { keep(n) }; return n } catch {
            renewing = nil
            if let e = error as? CloudError, e.refused { if session?.refresh == s.refresh { keep(nil) }; throw CloudError(status: 401, message: "Sign in again to sync.") }
            throw error
        }
    }

    // MARK: flights

    private struct Row: Codable {
        var user_id: String?, id, date, airline, `operator`, number, origin, destination, time, note: String, needs_check: Bool
        init(_ f: Flight, _ user: String) { user_id = user; id = f.id; date = f.date; airline = f.airline; `operator` = f.operator; number = f.number; origin = f.from; destination = f.to; time = f.time; note = f.note; needs_check = f.check }
        var flight: Flight { var f = Flight(id: id, date: date, airline: airline, number: number, from: origin, to: destination); f.operator = `operator`; f.time = time; f.note = note; f.check = needs_check; return f }
    }

    func load() async throws -> [Flight] {
        var out: [Flight] = []
        while true {
            let page = try JSONDecoder().decode([Row].self, from: try await signed("GET", "rest/v1/flights", [.init(name: "select", value: "*"), .init(name: "order", value: "date,id"), .init(name: "limit", value: "1000"), .init(name: "offset", value: "\(out.count)")]))
            out += page.map(\.flight); if page.count < 1000 { return out }
        }
    }

    func save(_ list: [Flight], onlyNew: Bool) async throws {
        let user = try await fresh().id
        _ = try await signed("POST", "rest/v1/flights", [.init(name: "on_conflict", value: "user_id,id")], body: try JSONEncoder().encode(list.map { Row($0, user) }),
                             prefer: "return=minimal,resolution=\(onlyNew ? "ignore" : "merge")-duplicates")
    }

    func remove(_ id: String) async throws {
        let user = try await fresh().id
        _ = try await signed("DELETE", "rest/v1/flights", [.init(name: "user_id", value: "eq.\(user)"), .init(name: "id", value: "eq.\(id)")])
    }

    // MARK: requests

    private func signed(_ method: String, _ path: String, _ query: [URLQueryItem] = [], body: Data? = nil, prefer: String? = nil) async throws -> Data {
        do { return try await call(method, path, query, body: body, bearer: try await fresh().access, prefer: prefer) }
        catch let e as CloudError where e.status == 401 && session != nil { return try await call(method, path, query, body: body, bearer: try await fresh(force: true).access, prefer: prefer) }
    }

    private func call(_ method: String, _ path: String, _ query: [URLQueryItem] = [], body: Data? = nil, bearer: String? = nil, prefer: String? = nil) async throws -> Data {
        var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            c.queryItems = query
            c.percentEncodedQuery = c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        var r = URLRequest(url: c.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        r.httpMethod = method; r.httpBody = body
        r.setValue(key, forHTTPHeaderField: "apikey"); r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let bearer { r.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization") }
        if let prefer { r.setValue(prefer, forHTTPHeaderField: "Prefer") }
        let (data, reply) = try await URLSession.shared.data(for: r)
        let status = (reply as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            throw CloudError(status: status, message: (j?["message"] ?? j?["msg"] ?? j?["error_description"]) as? String ?? "The server did not answer properly.")
        }
        return data
    }
}

private enum Keychain {
    static let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "flightsy", kSecAttrAccount as String: "session"]
    static func read() -> Session? {
        var out: AnyObject?
        guard SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { a, _ in a } as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return try? JSONDecoder().decode(Session.self, from: d)
    }
    static func write(_ s: Session?) {
        SecItemDelete(query as CFDictionary)
        guard let s, let d = try? JSONEncoder().encode(s) else { return }
        SecItemAdd(query.merging([kSecValueData as String: d, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { a, _ in a } as CFDictionary, nil)
    }
}

private extension Data {
    var urlSafe: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
}
