// Checks a flights CSV the way the app reads it. Usage: node .claude/skills/add-flight/check.js flights.csv
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '../../../web'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
if (!process.argv[2]) { console.log('Give the path of a CSV file.'); process.exit(1); }
const { CSV, AIRLINES } = new Function(read('shared.js') + '\nreturn { CSV, AIRLINES };')();
const airports = new Set(JSON.parse(read('airports.json')).map(a => a[0]));
let rows = CSV.rows(fs.readFileSync(process.argv[2], 'utf8'));
if (CSV.isFlighty(rows)) rows = new Function(read('flighty.js') + '\nreturn fromFlighty;')()(rows, AIRLINES, CSV.head);
const { list, bad } = CSV.read(rows, c => airports.has(c)), names = new Set(Object.values(AIRLINES)), warn = [];
list.forEach((f, i) => {
  const prev = list[i - 1], label = `${f.date} ${f.from}-${f.to}`;
  console.log([f.date, `${f.from}-${f.to || '?'}`, f.airline, f.number, f.time, f.note].filter(Boolean).join('  '));
  if (!f.to) warn.push(`${label}: no arrival airport`);
  if (f.from === f.to) warn.push(`${label}: leaves from and lands at the same airport`);
  if (f.airline && !names.has(f.airline)) warn.push(`${label}: "${f.airline}" is not in AIRLINES${AIRLINES[f.number.slice(0, 2)] ? `, did you mean "${AIRLINES[f.number.slice(0, 2)]}"?` : ', so it may not get a logo'}`);
  if (f.time && !/^\d\d:\d\d(-\d\d:\d\d([+-]\d)?)?$/.test(f.time)) warn.push(`${label}: time "${f.time}" should look like 18:30-08:15+1`);
  if (prev && prev.date === f.date && prev.to !== f.from) warn.push(`${label}: does not leave from ${prev.to}, where the flight before it landed`);
});
if (bad.length) warn.push(`The app would skip line ${bad.join(', ')}: check the date and airport codes`);
console.log(`\n${list.length} ${list.length === 1 ? 'flight' : 'flights'} ready to import.` + (warn.length ? '\nLook at:\n- ' + warn.join('\n- ') : ' No problems found.'));
process.exitCode = bad.length ? 1 : 0;
