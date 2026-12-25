// Public settings. Both Supabase values are meant to be visible in the browser: the rules in
// supabase/schema.sql are what keep each person's flights private. Never put a secret or service_role key here.
// Leave them empty to run without accounts; flights are then saved in the browser only.
window.APP_CONFIG = {
  supabaseUrl: 'https://mtvilqyhzdsfeacwzoao.supabase.co',
  supabaseKey: 'sb_publishable_CCyLE_ciBEtnRcYYUZYs9w_41UpaqAG',
  // Set to true once Apple is set up for the website in Supabase (it needs a Services ID and a key from Apple).
  // The iPhone app does not use this.
  appleOnWeb: false,
};
