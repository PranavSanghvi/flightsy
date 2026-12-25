import SwiftUI

struct FlightForm: View {
    let start: Flight, editing: Bool
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    @Environment(\.dismiss) private var dismiss
    @State private var f: Flight
    @State private var date: Date
    @State private var from: String
    @State private var to: String
    @State private var problem = ""
    @FocusState private var focus: Field?
    enum Field { case number, from, to, airline, note }

    init(start: Flight, editing: Bool) {
        self.start = start; self.editing = editing
        _f = State(initialValue: start); _date = State(initialValue: Day.date(start.date) ?? Date()); _from = State(initialValue: Self.label(start.from)); _to = State(initialValue: Self.label(start.to))
    }
    private static func label(_ c: String) -> String { Shared.airports[c].map { "\(c) \($0.city)" } ?? c }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Date", selection: $date, displayedComponents: .date)
                    LabeledContent("Flight number") { TextField("UA1604", text: $f.number).textInputAutocapitalization(.characters).autocorrectionDisabled().multilineTextAlignment(.trailing).focused($focus, equals: .number).submitLabel(.next).onSubmit { focus = .from } }
                }
                Section { place("From", $from, \.from, .from, next: .to); place("To", $to, \.to, .to, next: .airline) }
                Section {
                    LabeledContent("Airline") { TextField("From the flight number", text: $f.airline).multilineTextAlignment(.trailing).focused($focus, equals: .airline) }
                    TextField("Note", text: $f.note, axis: .vertical).lineLimit(1...6).focused($focus, equals: .note)
                }
                if !problem.isEmpty { Section { Text(problem).foregroundStyle(Color.hot) } }
                if !editing { Section { Button("Save and add next leg") { save(again: true) } } }
            }
            .scrollDismissesKeyboard(.interactively).navigationTitle(editing ? "Edit flight" : "Add a flight").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save(again: false) }.fontWeight(.semibold) }
            }
            .onChange(of: focus) { was, _ in if was == .number { tidy() } }
        }
    }

    @ViewBuilder private func place(_ title: String, _ text: Binding<String>, _ code: WritableKeyPath<Flight, String>, _ field: Field, next: Field) -> some View {
        LabeledContent(title) {
            TextField("City or code", text: text).multilineTextAlignment(.trailing).autocorrectionDisabled().focused($focus, equals: field)
                .onChange(of: text.wrappedValue) { _, v in f[keyPath: code] = Self.resolve(v) }
        }
        if focus == field, text.wrappedValue != Self.label(f[keyPath: code]) || f[keyPath: code].isEmpty {
            ForEach(Shared.search(text.wrappedValue, used: Set(log.flights.flatMap { [$0.from, $0.to] })), id: \.code) { a in
                Button { text.wrappedValue = Self.label(a.code); f[keyPath: code] = a.code; focus = next } label: {
                    HStack(spacing: 12) { Text(a.code).fontWeight(.semibold).frame(width: 44, alignment: .leading); VStack(alignment: .leading) { Text(a.city.isEmpty ? a.name : a.city); Text(a.name).font(.footnote).foregroundStyle(Color.dim).lineLimit(1) } }.foregroundStyle(Color.ink)
                }
            }
        }
    }
    /// Only a bare code or the exact text a suggestion fills in counts, so "New York" is never read as the code NEW.
    private static func resolve(_ v: String) -> String {
        let v = v.trimmingCharacters(in: .whitespaces), c = String(v.prefix(3)).uppercased(); return Shared.airports[c] != nil && (v.count == 3 || v == label(c)) ? c : ""
    }
    private func tidy() {
        f.number = String(f.number.uppercased().filter { !$0.isWhitespace }.prefix(12)); if f.airline.isEmpty, let a = Shared.airlines[String(f.number.prefix(2))] { f.airline = a }
    }

    private func save(again: Bool) {
        tidy(); f.date = Day.text(date)
        f.airline = String(f.airline.trimmingCharacters(in: .whitespaces).prefix(80)); f.note = String(f.note.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        problem = f.from.isEmpty ? "Choose a departure airport from the list." : f.to.isEmpty ? "Choose an arrival airport from the list." : f.from == f.to ? "The two airports are the same."
            : !editing && !log.demo && log.flights.contains { $0.date == f.date && $0.from == f.from && $0.to == f.to } ? "You already have this route on that day." : ""
        guard problem.isEmpty else { return }
        if editing, (f.number, f.date, f.from, f.to) != (start.number, start.date, start.from, start.to) { f.time = ""; f.operator = "" } // they belonged to the flight as it was
        if !editing { f.id = "\(f.date)-\(f.from)\(f.to)-\(UUID().uuidString.prefix(5).lowercased())" }
        guard log.put([f]) else { problem = "This phone is out of space, so that did not save."; return }
        if again { let last = f; f = Flight(from: last.to); from = Self.label(last.to); to = ""; focus = .number; return }
        screen.reset(); screen.tab = .flights; screen.query = ""; dismiss()
        let id = f.id; Task { try? await Task.sleep(for: .milliseconds(400)); screen.open = id }
    }
}
