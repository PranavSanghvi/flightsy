// Where flights are kept: in this browser until someone signs in, then in their account.
// makeStore() returns { user, load, put, putMany, remove, google, signOut, deleteAccount, onUser }.
const makeStore = () => {
  const KEY = 'flights-v1', cfg = window.APP_CONFIG || {};
  const cloud = cfg.supabaseUrl && cfg.supabaseKey && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;
  const readLocal = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const writeLocal = list => localStorage.setItem(KEY, JSON.stringify(list)); // may throw when storage is full or blocked
  const toRow = f => ({ user_id: S.user.id, id: f.id, date: f.date, airline: f.airline, operator: f.operator, number: f.number, origin: f.from, destination: f.to, time: f.time, note: f.note, needs_check: !!f.check });
  const fromRow = r => ({ id: r.id, date: r.date, airline: r.airline, operator: r.operator, number: r.number, from: r.origin, to: r.destination, time: r.time, note: r.note, check: r.needs_check });
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const chunks = list => Array.from({ length: Math.ceil(list.length / 200) }, (_, i) => list.slice(i * 200, i * 200 + 200));
  const S = {
    accounts: !!cloud, user: null, moved: 0,
    load: async () => {
      if (!S.user) return readLocal();
      const out = [];
      for (let at = 0; ; at += 1000) { const page = ok(await cloud.from('flights').select('*').order('date').order('id').range(at, at + 999)); out.push(...page); if (page.length < 1000) return out.map(fromRow); }
    },
    put: f => S.putMany([f]),
    putMany: async list => {
      if (S.user) { for (const c of chunks(list)) ok(await cloud.from('flights').upsert(c.map(toRow))); return; }
      const m = new Map(readLocal().map(f => [f.id, f])); for (const f of list) m.set(f.id, f); writeLocal([...m.values()]);
    },
    remove: async id => { if (S.user) ok(await cloud.from('flights').delete().eq('user_id', S.user.id).eq('id', id)); else writeLocal(readLocal().filter(f => f.id !== id)); },
    google: async () => ok(await cloud.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: new URL('.', document.baseURI).href.replace(/\/$/, '') } })),
    signOut: async () => { const { error } = await cloud.auth.signOut({ scope: 'local' }); if (error) throw error; },
    deleteAccount: async () => { ok(await cloud.rpc('delete_my_account')); await cloud.auth.signOut({ scope: 'local' }); },
    // Calls back once at the start and again whenever someone signs in or out.
    onUser: fn => {
      if (!cloud) return fn();
      let known;
      const change = async session => {
        const id = session?.user?.id || null; if (id === known) return; known = id; S.user = session?.user || null; S.moved = 0;
        const local = S.user ? readLocal() : [];
        if (local.length) { // flights added before signing in join the account, and leave the browser only once they are saved
          try { for (const c of chunks(local)) ok(await cloud.from('flights').upsert(c.map(toRow), { ignoreDuplicates: true })); writeLocal([]); S.moved = local.length; } catch (e) { console.error(e); }
        }
        fn();
      };
      // Supabase asks that no other call is made inside this callback, hence the setTimeout.
      cloud.auth.onAuthStateChange((_, session) => setTimeout(() => change(session), 0));
    },
  };
  return S;
};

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
  read: (text, isAirport) => {
    const [head = [], ...rows] = CSV.rows(text), at = Object.fromEntries(head.map((h, i) => [h.trim().toLowerCase(), i])), bad = [];
    if (!('date' in at && 'from' in at && 'to' in at)) throw Error('The file needs columns named date, from and to.');
    const list = []; rows.forEach((r, i) => {
      const get = (k, n) => (r[at[k]] ?? '').trim().replace(/^'(?=[=+\-@])/, '').slice(0, n), f = { date: get('date', 10), airline: get('airline', 80), operator: get('operator', 80), number: get('number', 12).toUpperCase(), from: get('from', 3).toUpperCase(), to: get('to', 3).toUpperCase(), time: get('time', 60), note: get('note', 500), check: /^(yes|true|1)$/i.test(get('check', 5)) };
      const [y, m, d] = f.date.split('-').map(Number), real = /^\d{4}-\d\d-\d\d$/.test(f.date) && (new Date(Date.UTC(y, m - 1, d) || NaN).toJSON() || "").slice(0, 10) === f.date;
      if (!real || !isAirport(f.from) || (f.to && !isAirport(f.to))) return bad.push(i + 2);
      list.push({ id: `${f.date}-${f.number.replace(/[^A-Z0-9]/g, '')}-${f.from}${f.to}`, ...f });
    });
    return { list, bad };
  },
};
