// Product name and the connection to the online database.
// APP: the product name. LaaLa means "trust" in Kpelle. If it ever changes, also change index.html, manifest.json and the images in img/.
export const APP = { name: 'LaaLa', short: 'LaaLa', slogan: 'Run your business on trust.', support: '',
  // Shown in the Terms of use and Privacy note. Fill these in before going live.
  company: '', address: '', email: 'laala.system@gmail.com' };

// Change this whenever terms.html or privacy.html change in a real way: every owner is asked to accept again.
export const TERMS_VERSION = '2026-12';

// The two values below are public by design (safe to be in the app). The secret key is NEVER put here.
// Fill them in from Supabase → Project Settings → API ("Project URL" and the "publishable" key).
export const SUPABASE_URL = 'https://bnoengolcprpmariozzp.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_VVAHAEZ_7FSIUqSDauWDIg_Wgng2U5O';
