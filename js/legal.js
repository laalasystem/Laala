// Fills the Terms of use and Privacy note with the product's name and contact details from config.js.
import { APP, TERMS_VERSION } from './config.js';
const ph = t => `<span class="ph">[${t}]</span>`;
const val = { name: APP.name, company: APP.company || ph('YOUR COMPANY NAME'), address: APP.address || ph('YOUR ADDRESS'),
  email: APP.email || ph('YOUR EMAIL'), support: APP.support || ph('YOUR SUPPORT WHATSAPP NUMBER'), version: TERMS_VERSION };
document.querySelectorAll('[data-k]').forEach(el => { el.innerHTML = val[el.dataset.k] ?? ''; });
document.title = document.title.replace('BizDesk', APP.name);
