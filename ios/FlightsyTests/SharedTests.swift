import XCTest
@testable import Flightsy

/// The website's rules, run inside the app.
@MainActor final class SharedTests: XCTestCase {
    func testTheWebsitesFilesLoad() {
        XCTAssertGreaterThan(Shared.airports.count, 5000); XCTAssertEqual(Shared.airports["JFK"]?.city, "New York"); XCTAssertEqual(Shared.airlines["UA"], "United")
        XCTAssertEqual(Shared.sample.count, 15); XCTAssertNotNil(Shared.config["supabaseUrl"]); XCTAssertEqual(Shared.carrier(Flight(number: "DL1")), "DL")
        XCTAssertEqual(Flight(from: "JFK", to: "LHR").miles, 3442, accuracy: 3)
    }
    func testFlightyExport() throws {
        let head = "Date,Airline,Flight,From,To,Canceled,Diverted To,Gate Departure (Scheduled),Gate Arrival (Scheduled),PNR,Seat,Notes\n"
        let text = head + "2023-03-05,DAL,200,JFK,CDG,false,,2023-03-05T18:30,2023-03-06T08:15,SECRET,14A,\"Nice, quiet\"\n2023-04-01,AAL,10,JFK,LAX,true,,2023-04-01T09:00,2023-04-01T12:00,,,\n2023-05-01,BAW,117,LHR,JFK,false,BOS,2023-05-01T08:20,2023-05-01T11:10,,,\n2023-06-01,UAL,5,SFO,ORD,false,,2023-06-01T08:20,,,,\n"
        let r = try Shared.read(csv: text, here: [Flight(id: "x", date: "2023-06-01", from: "SFO", to: "ORD")])
        XCTAssertEqual(r.add.map(\.number), ["DL200", "BA117"]); XCTAssertEqual(r.off, 1); XCTAssertEqual(r.same, 1)
        XCTAssertEqual(r.add[0].time, "18:30-08:15+1"); XCTAssertEqual(r.add[0].airline, "Delta"); XCTAssertEqual(r.add[0].note, "Nice, quiet. Seat 14A"); XCTAssertEqual(r.add[1].to, "BOS")
    }
    func testCSVRoundTripAndBadFiles() throws {
        var f = Flight(id: "x", date: "2024-02-29", airline: "Delta", number: "DL1", from: "JFK", to: "LAX"); f.note = "said \"hi\", twice"; f.check = true
        let r = try Shared.read(csv: Shared.csv([f]), here: [])
        XCTAssertEqual(r.add.first?.note, f.note); XCTAssertEqual(r.add.first?.check, true)
        XCTAssertThrowsError(try Shared.read(csv: "a,b\n1,2", here: [])) { XCTAssertEqual($0.localizedDescription, "The file needs columns named date, from and to.") }
        XCTAssertEqual(try Shared.read(csv: "date,from,to\n2024-02-30,JFK,LAX\n2024-02-01,JFK,QQQ", here: []).bad, [2, 3])
    }
    func testAFlightsDayRunsInTheOrderItConnects() {
        func f(_ a: String, _ b: String, _ t: String = "") -> Flight { var f = Flight(id: a + b, date: "2024-05-01", from: a, to: b); f.time = t; return f }
        XCTAssertEqual(Flight.inOrder([f("DEN", "SFO"), f("ORD", "DEN"), f("JFK", "ORD")]).map(\.id), ["JFKORD", "ORDDEN", "DENSFO"])
        XCTAssertEqual(Flight.inOrder([f("AAA", "BBB", "18:00"), f("BBB", "AAA", "09:00")]).map(\.id), ["BBBAAA", "AAABBB"])
    }
    func testFlatMapMatchesTheWebsites() { // the numbers are from d3.geoEqualEarthRaw
        for (lon, lat, x, y) in [(1, 0.5, 0.8107116912821046, 0.567481419934245), (-3, 1.2, -1.7773129699698218, 1.194479348643208), (2.5, -1.5, 1.2851966405206006, -1.3124726483437903), (0.1, 0, 0.08615470820519329, 0)] { let p = EqualEarth.at(lon, lat); XCTAssertEqual(p.x, x, accuracy: 1e-9); XCTAssertEqual(p.y, y, accuracy: 1e-9) }
    }
    func testCountries() throws {
        let w = try XCTUnwrap(World.load())
        for (code, name) in ["JFK": "United States of America", "CDG": "France", "SYD": "Australia", "NRT": "Japan", "JNB": "South Africa"] {
            let a = Shared.airports[code]!; XCTAssertEqual(w.country(at: CGPoint(x: a.lon, y: a.lat)).map { w.countries[$0].name }, name)
        }
        XCTAssertEqual(w.country(at: CGPoint(x: -173, y: 65)).map { w.countries[$0].name }, "Russia") // the part past the date line
        let m = w.mask(visited: []); func land(_ lon: Double, _ lat: Double) -> Bool { m.bytes[(Int((90 - lat) / 180 * Double(m.height)) * m.width + Int((lon + 180) / 360 * Double(m.width))) * 4] > 127 }
        for (lon, lat) in [(-173.0, 65.0), (100, 70), (-40, 72), (-100, 40), (0, -80)] { XCTAssertTrue(land(lon, lat), "\(lon), \(lat) is land") }
        for (lon, lat) in [(0.0, 70.0), (-140, 74), (0, 85), (-30, 40), (-170, -17), (100, -30)] { XCTAssertFalse(land(lon, lat), "\(lon), \(lat) is sea") }
    }
}
