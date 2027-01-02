// Where flights are kept: in this browser until someone signs in, then in their account.
// makeStore() returns { user, load, put, putMany, remove, signIn, signOut, deleteAccount, onUser }.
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
    accounts: !!cloud, apple: !!cloud && !!cfg.appleOnWeb, user: null, moved: 0,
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
    signIn: async provider => ok(await cloud.auth.signInWithOAuth({ provider, options: { redirectTo: new URL('.', document.baseURI).href.replace(/\/$/, '') } })),
    signOut: async () => { const { error } = await cloud.auth.signOut({ scope: 'local' }); if (error) throw error; },
    // Only the iPhone app can cancel Sign in with Apple, so this says whether that is left to do.
    deleteAccount: async () => { const apple = !!S.user?.identities?.some(i => i.provider === 'apple'); ok(await cloud.rpc('delete_my_account')); await cloud.auth.signOut({ scope: 'local' }); return apple; },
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
