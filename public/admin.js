const root = document.querySelector('#admin-root');
const modal = document.querySelector('#admin-dialog');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = value => `Nu. ${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const number = value => Number(value).toLocaleString('en-IN');
const date = value => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Thimphu', day: 'numeric', month: 'short', year: 'numeric' });
const icons = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  shops: '<path d="M4 10v11h16V10M3 10l2-7h14l2 7M9 21v-8h6v8M3 10q2 4 5 0 4 4 8 0 3 4 5 0"/>',
  products: '<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 5 9-5M12 12v9M7 5l10 5"/>',
  orders: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
let admin = null;
let version = 0;
let current = { view: 'overview', q: '', page: 1 };
let toastTimer;
let modalBusy = false;

function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.textContent = ''; }, 6000);
}
async function api(path, options = {}) {
  const response = await fetch(`/api/admin${path}`, {
    ...options, headers: { ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let data;
  try { data = response.status === 204 ? null : await response.json(); }
  catch { throw new Error('The server returned an unreadable response. Please try again.'); }
  if (!response.ok) {
    const error = new Error(data.details?.map(item => `${item.path}: ${item.message}`).join('; ') || data.error || 'The request failed. Try again.');
    error.status = response.status;
    if (response.status === 401 && admin) {
      admin = null;
      modal.close();
      version++;
      login('Your session has expired. Log in again to continue.');
    }
    throw error;
  }
  return data;
}
function showError(element, error) {
  element.textContent = error.message || 'Could not connect. Check your connection and try again.';
  element.focus();
}
function login(message = '') {
  document.title = 'Admin login · Tshongkhang';
  root.innerHTML = `<div class="admin-login"><aside class="admin-login-intro"><a class="brand" href="/"><img src="/images/tshongkhang-logo.jpg" width="40" height="40" alt="">Tshongkhang</a><h2>A little oversight.<br>A thriving marketplace.</h2><p>Look after the shops, products and orders that bring local communities together.</p><a href="/">Visit the marketplace</a></aside>
    <main id="main" class="admin-login-content" tabindex="-1"><section><h1>Admin workspace</h1><p class="muted">Log in to manage Tshongkhang.</p><form id="admin-login-form">
    <label class="field">Email address<input name="email" type="email" autocomplete="username" required maxlength="254"></label>
    <label class="field">Password<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label>
    <div class="error" role="alert" tabindex="-1">${escape(message)}</div><button class="button full" type="submit">Log in</button></form>
    <p class="form-footer">Access is limited to admin accounts. Contact the site owner if you need an account.</p></section></main></div>`;
  const form = document.querySelector('#admin-login-form');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    button.textContent = 'Logging in…';
    form.querySelector('.error').textContent = '';
    try {
      admin = await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      await render();
    } catch (error) { showError(form.querySelector('.error'), error); }
    finally { button.disabled = false; button.textContent = 'Log in'; }
  };
}
function shell() {
  root.innerHTML = `<div class="admin-shell"><aside class="admin-rail"><header><a class="brand" href="/"><img src="/images/tshongkhang-logo.jpg" width="36" height="36" alt="">Tshongkhang</a><div class="workspace-label">Admin workspace</div></header>
    <nav aria-label="Admin navigation">${Object.keys(icons).map(name => `<a href="#${name}" ${name === current.view ? 'aria-current="page"' : ''}>${icon(name)}${name[0].toUpperCase() + name.slice(1)}</a>`).join('')}</nav>
    <div class="rail-bottom"><a href="/">Visit marketplace</a><div class="admin-account"><strong>${escape(admin.name)}</strong><small>${escape(admin.email)}</small><button id="admin-logout" class="text-button">Log out</button></div></div></aside>
    <main id="main" tabindex="-1"><div class="admin-topline"><span>Marketplace management</span><span class="admin-status">Admin access</span></div><div id="admin-content" aria-busy="true"><p class="loading" role="status">Loading ${escape(current.view)}…</p></div></main></div>`;
  document.querySelector('#admin-logout').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
      admin = null; version++; login(); toast('You have logged out.');
    } catch (error) { toast(error.message); button.disabled = false; }
  };
}
function heading(title, description, action = '') {
  return `<header class="admin-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</header>`;
}
function chart(daily) {
  const max = Math.max(1, ...daily.map(day => Number(day.orders)));
  return `<svg viewBox="0 0 560 240" role="img" aria-labelledby="chart-title chart-description"><title id="chart-title">Orders in the last seven days</title><desc id="chart-description">${escape(daily.map(day => `${day.day}: ${day.orders} orders`).join('; '))}. Dates use Bhutan time.</desc>
    ${[40, 90, 140, 190].map(y => `<line x1="5" y1="${y}" x2="555" y2="${y}" class="chart-grid"/>`).join('')}
    ${daily.map((day, i) => {
      const height = Number(day.orders) / max * 145;
      const x = i * 79 + 19;
      return `<rect class="chart-bar" x="${x}" y="${190 - height}" width="44" height="${height}" rx="4"/><text x="${x + 22}" y="${179 - height}" text-anchor="middle" class="chart-number">${number(day.orders)}</text><text x="${x + 22}" y="220" text-anchor="middle" class="chart-label">${escape(new Date(`${day.day}T12:00:00+06:00`).toLocaleDateString('en-GB', { timeZone: 'Asia/Thimphu', day: 'numeric', month: 'short' }))}</text>`;
    }).join('')}</svg>`;
}
const orderRows = orders => orders.map(order => `<tr><td><strong>${escape(order.customer_name)}</strong><small>${escape(order.id.slice(0, 8))}</small></td><td>${escape(order.business_name)}</td><td class="numeric">${money(order.total)}</td><td>${date(order.created_at)}</td><td><button class="text-button" data-order="${escape(order.id)}" aria-label="View order ${escape(order.id.slice(0, 8))}">View order</button></td></tr>`).join('');
const orderTable = orders => `<div class="admin-table-wrap" role="region" aria-label="Orders" tabindex="0"><table><thead><tr><th scope="col">Customer / reference</th><th scope="col">Shop</th><th scope="col">Order value</th><th scope="col">Placed</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${orderRows(orders)}</tbody></table></div>`;

async function overview() {
  const data = await api('/analytics');
  return heading('The marketplace, at a glance.', 'A simple view of your shops, inventory and customer orders.', '<button class="button secondary" data-refresh>Refresh</button>') +
    `<div class="admin-stats">${[
      ['Shops', number(data.shops), 'Local businesses'], ['Products', number(data.products), 'Across all shops'],
      ['Orders', number(data.orders), 'All time'], ['Order value', money(data.order_value), 'All time · payment not collected'],
    ].map(([label, value, note]) => `<div class="admin-stat"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('')}</div>
    <div class="admin-overview"><section class="admin-chart"><h2>A week of orders</h2><p>Orders placed each day · Bhutan time</p>${chart(data.daily)}</section><aside class="admin-stock"><h2>Inventory watch</h2><strong>${number(data.low_stock)}</strong><p>Products with five or fewer units in stock, including sold-out products.</p><a href="#products">Manage inventory</a></aside></div>
    <div class="admin-section-heading"><h2>Latest orders</h2><a href="#orders">View all orders</a></div>${data.recent_orders.length ? orderTable(data.recent_orders) : '<div class="admin-empty"><h2>No orders yet</h2><p>New customer orders will appear here as they are placed.</p></div>'}`;
}
function rowActions(kind, item, name) {
  return `<div class="row-actions"><button class="text-button" data-edit="${item.id}" aria-label="Edit ${escape(name)}">Edit</button><button class="text-button danger" data-delete="${item.id}" aria-label="Delete ${escape(name)}">Delete</button></div>`;
}
async function list() {
  const { view, q, page } = current;
  const result = await api(`/${view}?${new URLSearchParams({ q, page })}`);
  const singular = view === 'shops' ? 'shop' : 'product';
  const descriptions = { shops: 'Look after shop profiles and seller access.', products: 'Keep the catalog and stock up to date across all shops.', orders: 'Browse saved customer orders and their details. Payment is not collected by Tshongkhang.' };
  let table = '';
  if (result.items.length) {
    if (view === 'orders') table = orderTable(result.items);
    else {
      const shops = view === 'shops';
      table = `<div class="admin-table-wrap" role="region" aria-label="${view}" tabindex="0"><table><thead><tr>${(shops ? ['Shop', 'Location', 'Products', 'Created', 'Actions'] : ['Product', 'Shop', 'Price', 'Stock', 'Actions']).map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${result.items.map(item => shops
        ? `<tr><td><strong><a href="/${escape(item.slug)}/">${escape(item.business_name)}</a></strong><small>${escape(item.email)}</small></td><td>${escape(item.location) || '—'}</td><td>${number(item.product_count)}<small><button class="text-button" data-add-for="${item.id}">Add product</button></small></td><td>${date(item.created_at)}</td><td>${rowActions(view, item, item.business_name)}</td></tr>`
        : `<tr><td><strong><a href="/products/${item.id}">${escape(item.name)}</a></strong></td><td>${escape(item.business_name)}</td><td class="numeric">${money(item.price)}</td><td><span class="badge ${item.stock === 0 ? 'empty' : ''}">${number(item.stock)} ${item.stock <= 5 ? '· Low stock' : 'available'}</span></td><td>${rowActions(view, item, item.name)}</td></tr>`).join('')}</tbody></table></div>`;
    }
  } else table = `<div class="admin-empty"><h2>${q ? 'No matches found' : `No ${view} yet`}</h2><p>${q ? 'Try a different name or clear your search.' : view === 'orders' ? 'Customer orders will appear here when they are placed.' : `Add your first ${singular} to get started.`}</p>${q ? '<button class="button secondary" data-clear>Clear search</button>' : ''}</div>`;
  return { items: result.items, markup: heading(view[0].toUpperCase() + view.slice(1), descriptions[view], view === 'orders' ? '' : `<button class="button" data-add>Add ${singular}</button>`) +
    `<form id="admin-search" class="admin-toolbar" role="search"><label class="field">Search ${view}<input type="search" name="q" value="${escape(q)}" maxlength="150" placeholder="${view === 'orders' ? 'Customer, shop or order reference' : view === 'shops' ? 'Shop name, email or location' : 'Product or shop name'}"></label><button class="button secondary">Search</button></form><div id="list-results">${table}</div>
    <div class="admin-pager"><span>${number(result.total)} ${result.total === 1 ? view.slice(0, -1) : view}${result.total ? ` · Page ${page} of ${Math.ceil(result.total / result.page_size)}` : ''}</span><div class="actions"><button class="button secondary small" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button><button class="button secondary small" data-page="${page + 1}" ${page * result.page_size >= result.total ? 'disabled' : ''}>Next</button></div></div>` };
}
async function render() {
  if (!admin) return login();
  const view = location.hash.slice(1);
  current.view = Object.hasOwn(icons, view) ? view : 'overview';
  const token = ++version;
  document.title = `${current.view[0].toUpperCase() + current.view.slice(1)} · Tshongkhang admin`;
  shell();
  const content = document.querySelector('#admin-content');
  try {
    const result = current.view === 'overview' ? { markup: await overview(), items: [] } : await list();
    if (version !== token) return;
    content.innerHTML = result.markup;
    content.setAttribute('aria-busy', 'false');
    const refresh = content.querySelector('[data-refresh]');
    if (refresh) refresh.onclick = render;
    content.querySelector('#admin-search')?.addEventListener('submit', event => {
      event.preventDefault(); current.q = new FormData(event.currentTarget).get('q').trim(); current.page = 1; render();
    });
    content.querySelector('[data-clear]')?.addEventListener('click', () => { current.q = ''; current.page = 1; render(); });
    content.querySelectorAll('[data-page]').forEach(button => { button.onclick = () => { current.page = Number(button.dataset.page); render(); }; });
    content.querySelector('[data-add]')?.addEventListener('click', () => openEditor(current.view));
    content.querySelectorAll('[data-edit]').forEach(button => { button.onclick = () => openEditor(current.view, result.items.find(item => item.id === button.dataset.edit)); });
    content.querySelectorAll('[data-delete]').forEach(button => { button.onclick = () => openDelete(current.view, result.items.find(item => item.id === button.dataset.delete)); });
    content.querySelectorAll('[data-add-for]').forEach(button => { button.onclick = () => openEditor('products', null, result.items.find(item => item.id === button.dataset.addFor)); });
    content.querySelectorAll('[data-order]').forEach(button => { button.onclick = () => openOrder(button.dataset.order); });
  } catch (error) {
    if (version !== token) return;
    content.setAttribute('aria-busy', 'false');
    content.innerHTML = `<div class="admin-error" role="alert"><p>${escape(error.message)}</p><button class="button secondary" data-retry>Try again</button></div>`;
    content.querySelector('[data-retry]').onclick = render;
  }
}
function field(label, name, value = '', type = 'text', attributes = '') {
  return `<label class="field">${label}<input name="${name}" type="${type}" value="${escape(value)}" ${attributes}></label>`;
}
function textarea(label, name, value = '', max = 2000) {
  return `<label class="field">${label}<textarea name="${name}" rows="3" maxlength="${max}">${escape(value)}</textarea></label>`;
}
function openModal(title, body) {
  if (modal.open) return;
  modalBusy = false;
  modal.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2><button type="button" class="icon-button" aria-label="Close dialog" data-close>×</button></div>${body}`;
  modal.querySelector('[data-close]').onclick = closeModal;
  modal.querySelectorAll('[data-cancel]').forEach(button => { button.onclick = closeModal; });
  modal.querySelector('form')?.addEventListener('input', event => { event.currentTarget.dataset.dirty = 'true'; });
  modal.oncancel = event => { event.preventDefault(); closeModal(); };
  modal.showModal();
}
function closeModal() {
  if (modalBusy) return;
  if (modal.querySelector('form[data-dirty="true"]') && !window.confirm('Discard your unsaved changes?')) return;
  modal.close();
}
async function openEditor(kind, item = null, shop = null) {
  const shops = kind === 'shops';
  const singular = shops ? 'shop' : 'product';
  const record = item || {};
  let fields;
  if (shops) fields = field('Shop name', 'business_name', record.business_name, 'text', 'required maxlength="150"') +
    field('Seller email', 'email', record.email, 'email', 'required maxlength="254" autocomplete="off"') +
    field(item ? 'New seller password (optional)' : 'Seller password', 'password', '', 'password', `${item ? '' : 'required'} minlength="8" maxlength="128" autocomplete="new-password"`) +
    (item ? '<p class="admin-dialog-note">Leave the password blank to keep seller access unchanged. Setting a new password logs out existing seller sessions. The shop address stays the same.</p>' : '<p class="admin-dialog-note">The seller uses this email and password to log in. A unique shop address is created automatically.</p>') +
    `<div class="admin-form-row">${field('Phone (optional)', 'phone', record.phone, 'tel', 'maxlength="26"')}${field('Location', 'location', record.location, 'text', 'maxlength="250"')}</div>` +
    textarea('Description', 'description', record.description) + field('Logo URL (optional)', 'logo_url', record.logo_url, 'text', 'maxlength="2048" placeholder="https://…"');
  else fields = (item || shop ? `<p class="admin-dialog-note">Shop: ${escape(shop?.business_name || record.business_name)}</p>` : `<div class="shop-picker"><label class="field">Find a shop<input type="search" id="shop-search" placeholder="Search shop name or email" maxlength="150"></label><div class="field"><label for="shop-choice">Shop</label><select id="shop-choice" name="seller_id" required aria-describedby="picker-status"><option value="">Choose a shop</option></select></div><div id="picker-status" role="status"></div><div class="admin-pager"><span>Search to find a shop</span><div class="actions"><button type="button" class="text-button" data-shops-prev disabled>Previous shops</button><button type="button" class="text-button" data-shops-next disabled>More shops</button></div></div></div>`) +
    field('Product name', 'name', record.name, 'text', 'required maxlength="150"') +
    `<div class="admin-form-row">${field('Price (Nu.)', 'price', record.price, 'number', 'required min="0.01" max="9999999999.99" step="0.01"')}${field('Stock available', 'stock', record.stock ?? 0, 'number', 'required min="0" max="2147483647" step="1"')}</div>` +
    textarea('Description', 'description', record.description) + field('Product image URL (optional)', 'image_url', record.image_url, 'text', 'maxlength="2048" placeholder="https://…"');
  openModal(`${item ? 'Edit' : 'Add'} ${singular}`, `<form id="admin-editor">${fields}<div class="error" role="alert" tabindex="-1"></div><div class="dialog-actions"><button type="button" class="button secondary" data-cancel>Cancel</button><button type="submit" class="button">${item ? 'Save changes' : `Add ${singular}`}</button></div></form>`);
  const form = modal.querySelector('form');
  const submit = form.querySelector('[type="submit"]');
  const errorElement = form.querySelector('.error');
  if (!shops && !item && !shop) setupShopPicker(form);
  form.onsubmit = async event => {
    event.preventDefault();
    const picker = form.querySelector('select[name="seller_id"]');
    if (picker && (picker.disabled || !picker.value)) {
      return showError(errorElement, new Error('Choose a shop before adding a product.'));
    }
    const values = Object.fromEntries(new FormData(form));
    if (shops) {
      values.phone ||= null; values.logo_url ||= null;
      if (item && !values.password) delete values.password;
    } else {
      // Normalize decimal input without going through floating point arithmetic.
      const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(values.price);
      if (!match) return showError(errorElement, new Error('Enter a price with at most two decimal places.'));
      values.price = `${BigInt(match[1])}.${(match[2] || '').padEnd(2, '0')}`;
      values.stock = Number(values.stock); values.image_url ||= null;
      if (!item && shop) values.seller_id = shop.id;
    }
    modalBusy = true; submit.disabled = true; submit.textContent = 'Saving…'; errorElement.textContent = '';
    try {
      await api(`/${kind}${item ? `/${item.id}` : ''}`, { method: item ? 'PUT' : 'POST', body: values });
      modal.close(); toast(`${shops ? 'Shop' : 'Product'} ${item ? 'updated' : 'added'}.`); await render();
    } catch (error) { showError(errorElement, error); }
    finally { modalBusy = false; submit.disabled = false; submit.textContent = item ? 'Save changes' : `Add ${singular}`; }
  };
}
function setupShopPicker(form) {
  let page = 1, query = '', timer, sequence = 0;
  const select = form.querySelector('select');
  const previous = form.querySelector('[data-shops-prev]');
  const next = form.querySelector('[data-shops-next]');
  const status = form.querySelector('#picker-status');
  async function load() {
    if (!modal.open || !form.isConnected) return;
    const token = ++sequence;
    previous.disabled = next.disabled = true;
    select.disabled = true;
    status.textContent = 'Loading shops…';
    try {
      const result = await api(`/shops?${new URLSearchParams({ q: query, page })}`);
      if (token !== sequence || !modal.open || !form.isConnected) return;
      select.innerHTML = '<option value="">Choose a shop</option>' + result.items.map(shop => `<option value="${shop.id}">${escape(shop.business_name)} (${escape(shop.email)})</option>`).join('');
      status.textContent = result.total ? `${result.total} ${result.total === 1 ? 'shop' : 'shops'} found. Choose a shop below the search field.` : 'No shops found. Try another search or add a shop first.';
      previous.disabled = page <= 1;
      next.disabled = page * result.page_size >= result.total;
    } catch (error) { if (token === sequence) status.textContent = error.message; }
    finally { if (token === sequence) select.disabled = false; }
  }
  previous.onclick = () => { page--; load(); };
  next.onclick = () => { page++; load(); };
  form.querySelector('#shop-search').oninput = event => {
    query = event.target.value.trim(); page = 1; sequence++;
    // Clear the previous choice immediately so it cannot be saved during a new search.
    select.innerHTML = '<option value="">Choose a shop</option>';
    clearTimeout(timer); timer = setTimeout(load, 250);
  };
  load();
}
function openDelete(kind, item) {
  const singular = kind === 'shops' ? 'shop' : 'product';
  openModal(`Delete ${singular}?`, `<p>Delete <strong>${escape(item.business_name && kind === 'shops' ? item.business_name : item.name)}</strong>? This cannot be undone.</p><p class="admin-dialog-note">${kind === 'shops' ? 'Shops with products or saved orders cannot be deleted. Remove their products first; shops with order history must be kept.' : 'The product will be removed from the storefront. Saved order details will be preserved.'}</p><form><div class="error" role="alert" tabindex="-1"></div><div class="dialog-actions"><button type="button" class="button secondary" data-cancel>Keep ${singular}</button><button type="submit" class="button danger">Delete ${singular}</button></div></form>`);
  modal.querySelector('form').onsubmit = async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('[type="submit"]');
    button.disabled = true; modalBusy = true;
    try {
      await api(`/${kind}/${item.id}`, { method: 'DELETE' });
      modal.close(); toast(`${singular[0].toUpperCase() + singular.slice(1)} deleted.`);
      current.page = 1; await render();
    } catch (error) { showError(modal.querySelector('.error'), error); }
    finally { modalBusy = false; button.disabled = false; }
  };
}
async function openOrder(id) {
  openModal('Order details', '<div id="order-content" role="status">Loading order…</div>');
  const content = modal.querySelector('#order-content');
  try {
    const order = await api(`/orders/${id}`);
    if (!modal.open || !content.isConnected) return;
    content.removeAttribute('role');
    const lineTotal = item => {
      const cents = BigInt(item.unit_price.replace('.', '')) * BigInt(item.quantity);
      return money(`${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`);
    };
    content.innerHTML = `<p class="admin-dialog-note">Placed on ${date(order.created_at)} · Payment not collected</p><dl class="order-details">${[
      ['Reference', order.id], ['Shop', order.business_name], ['Customer', order.customer_name], ['Phone', order.customer_phone], ['Address', order.customer_address], ['Note', order.note || '—'],
    ].map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl><h3>Items ordered</h3><ul class="order-items">${order.items.map(item => `<li><span>${escape(item.product_name)}<small>${item.quantity} × ${money(item.unit_price)}</small></span><strong>${lineTotal(item)}</strong></li>`).join('')}</ul><div class="summary-line total"><span>Total</span><strong>${money(order.total)}</strong></div>`;
  } catch (error) { if (content.isConnected) { content.setAttribute('role', 'alert'); content.textContent = error.message; } }
}
window.addEventListener('hashchange', () => { current.q = ''; current.page = 1; render(); });
window.addEventListener('beforeunload', event => {
  if (modal.open && modal.querySelector('form[data-dirty="true"]')) { event.preventDefault(); event.returnValue = ''; }
});
try { admin = await api('/auth/me'); await render(); }
catch (error) {
  if (error.status === 401) login();
  else { login(); showError(document.querySelector('.error'), error); }
}
