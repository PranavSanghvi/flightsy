import SwiftUI

/// What is being looked at: the year, the tab, the open flight and so on.
@MainActor @Observable final class Screen {
    enum Tab: String, CaseIterable { case flights = "Flights", stats = "Stats" }
    enum Page: Identifiable { case add(Flight), edit(Flight), account, share([Flight]); var id: String { switch self { case .add: "add"; case .edit(let f): f.id; case .account: "account"; case .share: "share" } } }
    struct Toast: Equatable { let id = UUID(); let text: String; var action: String?; var act: (() -> Void)?; static func == (a: Toast, b: Toast) -> Bool { a.id == b.id } }

    var tab = Tab.flights
    var year: String?
    var open: String?
    var port: String?
    var toCheck = false
    var query = ""
    var look = Look(rawValue: UserDefaults.standard.string(forKey: "look") ?? "") ?? .live { didSet { UserDefaults.standard.set(look.rawValue, forKey: "look") } }
    var km = UserDefaults.standard.bool(forKey: "km") { didSet { UserDefaults.standard.set(km, forKey: "km") } }
    var sharing: Bool { if case .share = page { true } else { false } }
    var detent = Screen.middle
    var page: Page?
    var toast: Toast?
    var replaying: Flight?
    var replayed = 0.0
    static let low = PresentationDetent.height(96), middle = PresentationDetent.fraction(0.5), high = PresentationDetent.large

    func distance(_ miles: Double) -> String { "\(number(miles)) \(km ? "km" : "mi")" }
    func number(_ miles: Double) -> String { Int((km ? miles * 1.609344 : miles).rounded()).formatted() }
    func say(_ text: String, action: String? = nil, act: (() -> Void)? = nil) { toast = Toast(text: text, action: action, act: act) }
    func reset() { year = nil; open = nil; port = nil; toCheck = false }

    func inYear(_ f: Flight) -> Bool { year == nil || f.year == year }
    func shown(_ list: [Flight]) -> [Flight] { list.filter { inYear($0) && (port == nil || $0.from == port || $0.to == port) && (!toCheck || $0.check) } }
}
