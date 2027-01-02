import AuthenticationServices
import SwiftUI

struct AccountView: View {
    let cloud: Cloud?, importing: () -> Void
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    @Environment(\.dismiss) private var dismiss
    @Environment(\.webAuthenticationSession) private var web
    @Environment(\.authorizationController) private var appleSheet
    @State private var busy = false
    @State private var nonce = ""
    @State private var problem = ""
    @State private var confirming = false
    @State private var leaving = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if log.signedIn { VStack(alignment: .leading, spacing: 4) { Text(log.email).fontWeight(.medium); Text(status).font(.subheadline).foregroundStyle(Color.dim) } }
                    if log.accounts, !log.signedIn || log.sync == .expired {
                        VStack(spacing: 10) {
                            SignInWithAppleButton(.continue) { nonce = Cloud.verifier(); $0.requestedScopes = [.email]; $0.nonce = Cloud.scrambled(nonce) } onCompletion: { apple($0) }
                                .signInWithAppleButtonStyle(.white).frame(height: 48).clipShape(.capsule)
                            Button { google() } label: { Text("Continue with Google").fontWeight(.semibold).frame(maxWidth: .infinity).frame(height: 48).foregroundStyle(.black).background(.white, in: .capsule) }.buttonStyle(.plain)
                            if busy { ProgressView().padding(.top, 4) }
                        }.disabled(busy).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                    }
                    if !problem.isEmpty { Text(problem).foregroundStyle(Color.hot) }
                } footer: { if !log.signedIn { Text("Your flights are saved on this phone. Sign in to see the same flights here and on the website.") } }
                Section {
                    Button("Import a file", systemImage: "square.and.arrow.down", action: importing)
                    ShareLink(item: CSVFile(text: log.demo ? "" : Shared.csv(log.flights)), preview: SharePreview("flightsy.csv")) { Label("Export as CSV", systemImage: "square.and.arrow.up") }.disabled(log.flights.isEmpty || log.demo)
                } footer: { Text(FlightsView.flighty) }
                Section { Picker("Distance", selection: Bindable(screen).km) { Text("Miles").tag(false); Text("Kilometers").tag(true) } }
                Section {
                    if let site = ShareView.site, let help = URL(string: site + "/support.html") { Link("Get help", destination: help) }
                    NavigationLink("Privacy") { PrivacyView() }
                }
                if log.signedIn { Section {
                    Button("Sign out") { if log.waiting > 0 { leaving = true } else { Task { await log.signOut(); dismiss() } } }
                    Button("Delete my account", role: .destructive) { confirming = true }.disabled(busy)
                } }
            }
            .foregroundStyle(Color.ink).navigationTitle("Your flights").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .confirmationDialog("This erases your account and every flight in it for good, here and on the website. If you signed in with Apple, you confirm with Apple next.", isPresented: $confirming, titleVisibility: .visible) { Button("Delete everything", role: .destructive) { erase() } }
            .confirmationDialog("\(count(log.waiting, "change")) \(log.waiting == 1 ? "has" : "have") not synced yet and will be lost.", isPresented: $leaving, titleVisibility: .visible) { Button("Sign out anyway", role: .destructive) { Task { await log.signOut(); dismiss() } } }
        }
    }
    private var status: String {
        switch log.sync {
        case .idle: "Synced with the website"
        case .working: "Syncing…"
        case .waiting(let why): why
        case .expired: "Sign in again to keep syncing. Nothing on this phone is lost."
        }
    }
    private func google() {
        guard let cloud else { return }
        enter { let secret = Cloud.verifier(), back = try await web.authenticate(using: cloud.signInPage(secret), callbackURLScheme: Cloud.callback); return try await cloud.finish(back, verifier: secret) }
    }
    private func apple(_ result: Result<ASAuthorization, Error>) {
        guard let cloud else { return }
        let nonce = nonce
        enter {
            guard let id = try result.get().credential as? ASAuthorizationAppleIDCredential, let data = id.identityToken, let token = String(data: data, encoding: .utf8) else { throw CloudError(status: 400, message: "Apple did not finish signing you in. Try again.") }
            return try await cloud.apple(token: token, nonce: nonce)
        }
    }
    private func enter(_ session: @escaping () async throws -> Session) {
        busy = true; problem = ""
        Task {
            defer { busy = false }
            do {
                let moved = log.signedIn(as: try await session()); dismiss()
                if moved > 0 { screen.say("\(count(moved, "flight")) moved into your account") }
            } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {}
            catch let e as ASAuthorizationError where e.code == .canceled {}
            catch is ASAuthorizationError { problem = "Apple did not finish signing you in. Check that this phone is signed in to iCloud, then try again." }
            catch { problem = (error as? CloudError)?.message ?? "That did not work. Check your connection and try again." }
        }
    }
    private func erase() {
        busy = true; problem = ""
        Task {
            defer { busy = false }
            do {
                let clean = try await log.deleteAccount(askApple: appleCode); dismiss()
                screen.say(clean ? "Your account and flights are deleted" : "Your account and flights are deleted. To finish, remove Flightsy from Sign in with Apple in this phone’s Settings.")
            } catch let e as ASAuthorizationError where e.code == .canceled {}
            catch { problem = "That did not work. Check your connection and try again." }
        }
    }
    /// A one-time code that lets the server cancel this person's Sign in with Apple. Nil if the phone is on another Apple account or Apple gives no code; deleting still goes ahead.
    private func appleCode(for person: String) async throws -> String? {
        do {
            guard case .appleID(let id) = try await appleSheet.performRequest(ASAuthorizationAppleIDProvider().createRequest()), id.user == person, let code = id.authorizationCode else { return nil }
            return String(data: code, encoding: .utf8)
        } catch let e as ASAuthorizationError where e.code != .canceled { return nil }
    }
}

struct CSVFile: Transferable {
    let text: String
    static var transferRepresentation: some TransferRepresentation { DataRepresentation(exportedContentType: .commaSeparatedText) { Data($0.text.utf8) }.suggestedFileName("flightsy.csv") }
}

/// The website's privacy page (web/privacy.html), for the app.
struct PrivacyView: View {
    var body: some View {
        List {
            Section("Without an account") { Text("Your flights are saved on this phone and are not sent to us. Deleting the app erases them.") }
            Section("With an account") { Text("If you sign in with Google, we receive your email address, name and profile picture link. If you sign in with Apple, we receive your email address, or a private one Apple makes for you. We store these with the flights you add. They are kept in a database run by Supabase. Database rules let you read and change only your own flights. Whoever runs Flightsy can technically access the database.") }
            Section("Deleting your data") { Text("Open the account page and choose Delete my account. That erases your account and all its flights, and cancels Sign in with Apple if you used it.") }
            Section("Sharing") { Text("Videos and pictures are made on this phone. A shared link contains the routes, dates and airlines you chose, inside the link itself. We don’t store it, so it can’t be taken back once sent. Upcoming flights, flight numbers and notes are never included.") }
            Section("Asking for help") { Text("If you write to us from the help page, your name, email address and message are emailed to us through a service called Resend.") }
            Section("What else loads") { Text("Nothing. The map and airport list are inside the app, and there are no ads and no analytics.") }
        }.foregroundStyle(Color.ink).navigationTitle("Privacy").navigationBarTitleDisplayMode(.inline)
    }
}
