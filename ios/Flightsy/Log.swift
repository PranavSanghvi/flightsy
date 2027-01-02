import Foundation
import Network
import Observation

/// The flight log. Everything is saved on the phone first, so it works offline; signed-in changes wait in `pending`
/// until the server has them.
@MainActor @Observable final class Log {
    /// A change the server has not seen yet. No flight means it was deleted.
    struct Change: Codable { var flight: Flight?; var onlyNew = false; var stamp = UUID() }
    private struct Saved: Codable { var flights: [Flight] = []; var pending: [String: Change] = [:]; var owner: String?; var email: String? }
    enum Sync: Equatable { case idle, working, waiting(String), expired }

    private(set) var flights: [Flight] = []
    private(set) var demo = false
    private(set) var sync = Sync.idle
    /// Goes up whenever a whole new set of flights arrives, so the globe can fly to it.
    private(set) var arrivals = 0
    private var saved = Saved()
    @ObservationIgnored private let cloud: Cloud?
    @ObservationIgnored private let file: URL
    @ObservationIgnored private var running: Task<Void, Never>?
    @ObservationIgnored private var again = false
    @ObservationIgnored private let network = NWPathMonitor()

    var accounts: Bool { cloud != nil }
    var signedIn: Bool { saved.owner != nil }
    var email: String { saved.email ?? "" }
    var waiting: Int { saved.pending.count }

    init(cloud: Cloud?, folder: URL = .applicationSupportDirectory) {
        self.cloud = cloud; file = folder.appendingPathComponent("flights.json")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let d = try? Data(contentsOf: file), let s = try? JSONDecoder().decode(Saved.self, from: d) { saved = s }
        else { Task { await cloud?.signOut() } } // the keychain outlives a deleted app, so a fresh install starts signed out
        show()
        network.pathUpdateHandler = { [weak self] p in if p.status == .satisfied { Task { @MainActor in if let self, self.waiting > 0 { self.refresh() } } } }
        network.start(queue: .global(qos: .utility))
    }

    private func show() { flights = Flight.inOrder((demo ? Shared.sample : saved.flights).filter { Day.date($0.date) != nil }) }
    @discardableResult private func store() -> Bool {
        do { try JSONEncoder().encode(saved).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]); return true } catch { return false }
    }

    // MARK: changes

    func showSample() { demo = true; show(); arrivals += 1 }
    func leaveSample() { demo = false; show(); arrivals += 1 }

    @discardableResult func put(_ list: [Flight]) -> Bool {
        let before = saved
        var m = Dictionary(saved.flights.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        for f in list { m[f.id] = f; if signedIn { saved.pending[f.id] = Change(flight: f) } }
        saved.flights = Array(m.values)
        guard store() else { saved = before; return false }
        demo = false; show(); refresh(); return true
    }

    func remove(_ f: Flight) {
        if demo { flights.removeAll { $0.id == f.id }; return }
        saved.flights.removeAll { $0.id == f.id }
        if signedIn { saved.pending[f.id] = Change(flight: nil) }
        store(); show(); refresh()
    }

    /// Adds the flights in a CSV or a Flighty export and says what happened.
    func read(file url: URL) throws -> String {
        let scoped = url.startAccessingSecurityScopedResource(); defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let data = try Data(contentsOf: url)
        guard data.count < 8_000_000 else { throw Shared.Unreadable(errorDescription: "That file is too large.") }
        guard let text = String(data: data, encoding: .utf8) else { throw Shared.Unreadable(errorDescription: "That file could not be read.") }
        let r = try Shared.read(csv: text, here: demo ? [] : saved.flights)
        if !r.add.isEmpty { guard put(r.add) else { throw Shared.Unreadable(errorDescription: "This phone is out of space, so that did not save.") }; arrivals += 1 }
        return [count(r.add.count, "flight") + " added", r.same > 0 ? "\(r.same) already here" : nil, r.off > 0 ? "\(r.off) canceled left out" : nil,
                r.bad.isEmpty ? nil : "\(count(r.bad.count, "row")) skipped (line \(r.bad.prefix(5).map(String.init).joined(separator: ", ")))"].compactMap { $0 }.joined(separator: ", ")
    }

    // MARK: account

    func signedIn(as s: Session) -> Int {
        if let owner = saved.owner, owner != s.id { saved = Saved() } // someone else's flights never move into this account
        var moved = 0
        if saved.owner == nil { // flights added before signing in join the account
            moved = saved.flights.count
            for f in saved.flights { saved.pending[f.id] = Change(flight: f, onlyNew: true) }
        }
        saved.owner = s.id; saved.email = s.email; demo = false; store(); show(); sync = .idle
        refresh(arrive: true); return moved
    }

    func signOut() async { running?.cancel(); running = nil; await cloud?.signOut(); empty() }
    /// Erases the account. Someone who uses Apple confirms with Apple first, so that their Apple sign-in is canceled too.
    /// `askApple` gets Apple's name for them and returns a code, or nil if Apple gave none. The result is false when the Apple sign-in could not be canceled.
    func deleteAccount(askApple: (String) async throws -> String?) async throws -> Bool {
        var clean = true
        if let cloud, let id = try await cloud.appleUser() {
            if let code = try await askApple(id) { clean = await cloud.cancelApple(code) } else { clean = false }
        }
        try await cloud?.deleteAccount(); running?.cancel(); running = nil; empty()
        return clean
    }
    private func empty() { saved = Saved(); demo = false; sync = .idle; store(); show(); arrivals += 1 }

    // MARK: syncing

    /// Sends what is waiting, then takes the server's list. Only one runs at a time; asking during one runs another after it.
    func refresh(arrive: Bool = false) {
        guard let cloud, let owner = saved.owner else { return }
        if running != nil { again = true; return }
        sync = .working
        running = Task {
            var result = Sync.idle
            do { try await push(cloud, owner); let list = try await cloud.load(); if saved.owner == owner, !Task.isCancelled { take(list, arrive) } }
            catch let e as CloudError where e.status == 401 { result = .expired }
            catch let e as CloudError where e.message.localizedCaseInsensitiveContains("limit reached") { result = .waiting("You have reached the limit of 5,000 flights.") }
            catch { result = .waiting(waiting > 0 ? "\(count(waiting, "change")) will sync when you are back online." : "Could not reach your account. Showing what is on this phone.") }
            guard saved.owner == owner, !Task.isCancelled else { return }
            running = nil; sync = result
            if again { again = false; if result == .idle { refresh() } }
        }
    }

    /// For pull to refresh. Also waits for a sync that was queued behind the one running.
    func refreshAndWait() async { refresh(); while let r = running { await r.value; if running == r { return } } }

    private func push(_ cloud: Cloud, _ owner: String) async throws {
        for onlyNew in [true, false] {
            let batch = saved.pending.filter { $0.value.flight != nil && $0.value.onlyNew == onlyNew }.sorted { $0.key < $1.key }
            for i in stride(from: 0, to: batch.count, by: 200) {
                let part = batch[i..<min(i + 200, batch.count)]
                try await cloud.save(part.compactMap(\.value.flight), onlyNew: onlyNew); settle(part.map { ($0.key, $0.value.stamp) }, owner)
            }
        }
        for (id, c) in saved.pending where c.flight == nil { try await cloud.remove(id); settle([(id, c.stamp)], owner) }
    }

    /// A flight changed again while it was being sent has a new stamp, so it stays in the queue.
    private func settle(_ sent: [(String, UUID)], _ owner: String) {
        guard saved.owner == owner else { return }
        for (id, stamp) in sent where saved.pending[id]?.stamp == stamp { saved.pending[id] = nil }
        store()
    }

    private func take(_ list: [Flight], _ arrive: Bool) {
        var m = Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        for (id, c) in saved.pending { if c.flight != nil, c.onlyNew, m[id] != nil { continue }; m[id] = c.flight }
        let next = Array(m.values), first = saved.flights.isEmpty && !next.isEmpty
        guard Set(next) != Set(saved.flights) || arrive else { return }
        saved.flights = next; store(); if !demo { show(); if arrive || first { arrivals += 1 } }
    }
}
