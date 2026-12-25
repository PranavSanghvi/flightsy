// Used by the website and the iPhone app, which runs this same file. Keep it free of anything that needs a browser.
const AIRLINES = {AA: 'American', AC: 'Air Canada', AF: 'Air France', AI: 'Air India', AM: 'Aeromexico', AS: 'Alaska', AY: 'Finnair', B6: 'JetBlue', BA: 'British Airways', CX: 'Cathay Pacific', DL: 'Delta', EK: 'Emirates', EY: 'Etihad', F9: 'Frontier', FR: 'Ryanair', G4: 'Allegiant', HA: 'Hawaiian', IB: 'Iberia', '6E': 'IndiGo', JL: 'Japan Airlines', KE: 'Korean Air', KL: 'KLM', LH: 'Lufthansa', LX: 'SWISS', NH: 'ANA', NK: 'Spirit', NZ: 'Air New Zealand', QF: 'Qantas', QR: 'Qatar Airways', SK: 'SAS', SQ: 'Singapore Airlines', TK: 'Turkish Airlines', TP: 'TAP Air Portugal', U2: 'easyJet', UA: 'United', UK: 'Vistara', UL: 'SriLankan', VS: 'Virgin Atlantic', WN: 'Southwest', WS: 'WestJet', S2: 'JetLite', WW: 'WOW air'};
// Logos are in logos/, by airline code. These three have none, so they get a tile with their code. A second color is for text that is not white.
const LIVERY = {UK: '#4b1d52 #d9b36a', S2: '#1c3f94', WW: '#a3238e'};
// Made-up trips for people who want to look around first. They are never saved.
const SAMPLE = [['2024-03-09', 'United', 'UA901', 'SFO', 'LHR'], ['2024-03-17', 'British Airways', 'BA285', 'LHR', 'SFO'], ['2024-07-02', 'Delta', 'DL422', 'JFK', 'LAX'], ['2024-10-11', 'Japan Airlines', 'JL1', 'SFO', 'HND'], ['2024-10-20', 'Singapore Airlines', 'SQ637', 'NRT', 'SIN'], ['2024-10-28', 'Qantas', 'QF2', 'SIN', 'SYD'], ['2024-11-09', 'Qantas', 'QF11', 'SYD', 'LAX'], ['2025-02-14', 'Air France', 'AF83', 'SFO', 'CDG'], ['2025-02-20', 'Air France', 'AF1204', 'CDG', 'FCO'], ['2025-02-27', 'Emirates', 'EK98', 'FCO', 'DXB'], ['2025-03-03', 'Emirates', 'EK763', 'DXB', 'JNB'], ['2025-03-12', 'Emirates', 'EK764', 'JNB', 'DXB'], ['2025-06-21', 'LATAM', 'LA505', 'MIA', 'SCL'], ['2025-07-01', 'LATAM', 'LA704', 'SCL', 'MAD'], ['2025-09-05', 'Icelandair', 'FI614', 'JFK', 'KEF']].map((r, i) => ({ id: 'sample-' + i, date: r[0], airline: r[1], number: r[2], from: r[3], to: r[4] }));

// CSV in and out. Import needs date, from and to; every other column is optional.
const CSV = {
  head: ['date', 'airline', 'operator', 'number', 'from', 'to', 'time', 'note', 'check'],
  // a leading = + - @ would run as a formula in a spreadsheet, so it gets a quote mark in front
  write: list => [CSV.head, ...list.map(f => CSV.head.map(k => { let v = k === 'check' ? (f.check ? 'yes' : '') : String(f[k] || ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }))].map(r => r.join(',')).join('\n'),
  rows: text => {
    const out = [[]]; let cell = '', quoted = false; text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += c; i++; } else if (c === '"') quoted = false; else cell += c; }
      else if (c === '"') quoted = true; else if (c === ',') { out.at(-1).push(cell); cell = ''; }
      else if (c === '\n') { out.at(-1).push(cell.replace(/\r$/, '')); cell = ''; out.push([]); } else cell += c;
    }
    out.at(-1).push(cell); return out.filter(r => r.some(c => c.trim()));
  },
  isFlighty: ([head = []]) => ['from', 'to', 'canceled', 'gate departure (scheduled)'].every(k => head.some(h => h.trim().toLowerCase() === k)),
  // Takes the rows of a file. A row that is null was left out on purpose.
  read: ([head = [], ...rows], isAirport) => {
    const at = Object.fromEntries(head.map((h, i) => [h.trim().toLowerCase(), i])), bad = [];
    if (!('date' in at && 'from' in at && 'to' in at)) throw Error('The file needs columns named date, from and to.');
    const list = []; rows.forEach((r, i) => {
      if (!r) return;
      const get = (k, n) => (r[at[k]] ?? '').trim().replace(/^'(?=[=+\-@])/, '').slice(0, n), f = { date: get('date', 10), airline: get('airline', 80), operator: get('operator', 80), number: get('number', 12).toUpperCase(), from: get('from', 3).toUpperCase(), to: get('to', 3).toUpperCase(), time: get('time', 60), note: get('note', 500), check: /^(yes|true|1)$/i.test(get('check', 5)) };
      const [y, m, d] = f.date.split('-').map(Number), real = /^\d{4}-\d\d-\d\d$/.test(f.date) && (new Date(Date.UTC(y, m - 1, d) || NaN).toJSON() || "").slice(0, 10) === f.date;
      if (!real || !isAirport(f.from) || (f.to && !isAirport(f.to))) return bad.push(i + 2);
      list.push({ id: `${f.date}-${f.number.replace(/[^A-Z0-9]/g, '')}-${f.from}${f.to}`, ...f });
    });
    return { list, bad };
  },
  // The flights in `list` that are not in `here` yet.
  fresh: (list, here, flighty) => {
    const key = f => [f.date, f.number, f.from, f.to].join(), have = new Set(here.map(key)), add = list.filter(f => !have.has(key(f)) && have.add(key(f)));
    if (!flighty) return add;
    // A flight typed in by hand may have no number, or a partner airline's, so for Flighty the same day and airports is the same flight.
    const theirs = new Set(list.map(key)), spare = here.filter(f => !theirs.has(key(f)));
    return add.filter(f => { const i = spare.findIndex(x => x.date === f.date && x.from === f.from && x.to === f.to); return i < 0 || !spare.splice(i, 1); });
  },
};
