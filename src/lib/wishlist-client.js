import { checkWishInput, findDuplicateWish } from './wishlist.js';

const DEMO_KEY = 'soundvault-demo-wishes';

async function request(url, method = 'GET', body) {
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Could not save the wish list (${response.status}).`);
  return result;
}

const serverStore = {
  list: async () => (await request('/api/wishlist')).wishes,
  save: (id, input) => request(id ? `/api/wishlist/${encodeURIComponent(id)}` : '/api/wishlist', id ? 'PUT' : 'POST', input),
  remove: (id) => request(`/api/wishlist/${encodeURIComponent(id)}`, 'DELETE'),
  interest: (id, interested) => request(`/api/wishlist/${encodeURIComponent(id)}/interest`, interested ? 'PUT' : 'DELETE'),
  status: (id, input) => request(`/api/admin/wishlist/${encodeURIComponent(id)}`, 'PUT', input)
};

// The development preview has no signed-in account, so wishes stay in this browser.
function demoStore(products, notify) {
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(DEMO_KEY) || '[]');
    } catch {
      return [];
    }
  };
  const write = (wishes) => localStorage.setItem(DEMO_KEY, JSON.stringify(wishes));
  const change = (id, values) => write(read().map((wish) => (wish.id === id ? { ...wish, ...values } : wish)));

  return {
    list: async () => read(),
    save: async (id, input) => {
      const { problem, value } = checkWishInput(input);
      if (problem) throw new Error(problem);
      if (id) return change(id, value);
      if (!input.allowDuplicate && findDuplicateWish(read(), value)) throw new Error('This looks like it is already on the wish list.');
      write([{
        ...value,
        id: `demo-wish-${Date.now()}`,
        requestedBy: 'you',
        alsoWantedBy: [],
        isMine: true,
        isInterested: false,
        status: 'wanted',
        note: '',
        productId: null,
        productName: '',
        createdAt: new Date().toISOString()
      }, ...read()]);
    },
    remove: async (id) => write(read().filter((wish) => wish.id !== id)),
    interest: async (id, interested) => change(id, { isInterested: interested, alsoWantedBy: interested ? ['you'] : [] }),
    status: async (id, input) => {
      const wish = read().find((item) => item.id === id);
      if (!wish) return;
      const note = input.status === 'wanted' ? '' : (input.note || '').trim();
      if (input.status === 'declined' && !note) throw new Error('Give a short reason for declining.');
      const product = input.status === 'available' ? products.find((item) => item.id === input.productId) : null;
      change(id, { status: input.status, note, productId: product?.id || null, productName: product?.name || '' });
      if (input.status !== wish.status && input.status !== 'wanted') {
        const available = input.status === 'available';
        notify({
          kind: available ? 'wish_available' : 'wish_declined',
          title: `${available ? 'Now available' : 'Declined'} · ${wish.name}`,
          body: note || `${wish.name} from the wish list ${available ? 'is now available' : 'was declined'}.`,
          wishId: id,
          productId: product?.id || null
        });
      }
    }
  };
}

export function createWishStore({ demo, products, notify }) {
  return demo ? demoStore(products, notify) : serverStore;
}
