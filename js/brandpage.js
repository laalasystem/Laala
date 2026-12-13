// The customer pages (order, book a table, rooms, rewards club, feedback) wear the business's own
// name, logo and colour, never the product's. d = { name, logo, color } from the database.
const DEF = '#0B6E4F';
const lightColour = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55; };
export const initials = name => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
export function brandPage(d) {
  if (!d) return;
  const c = /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : DEF, root = document.documentElement.style;
  root.setProperty('--c', c);
  root.setProperty('--on', lightColour(c) ? '#14201B' : '#FFFFFF');
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = c;
  const box = document.getElementById('blogo'); if (!box) return;
  box.textContent = '';
  if (/^data:image\/(png|jpe?g|webp);base64,/.test(d.logo || '')) { const i = new Image(); i.alt = d.name || ''; i.src = d.logo; box.appendChild(i); box.classList.add('pic'); }
  else box.textContent = initials(d.name);
  box.hidden = !box.textContent && !box.firstChild;
}
