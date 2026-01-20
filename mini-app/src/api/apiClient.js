const API_BASE = (import.meta.env?.VITE_API_URL || 'http://localhost:8787').replace(/\/$/, '');

async function safeFetchJson(url, { timeoutMs = 4500 } = {}){
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try{
    const res = await fetch(url, { signal: controller.signal });
    if(!res.ok) throw new Error(`API ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export async function loadCatalog(storeId){
  return await safeFetchJson(`${API_BASE}/api/catalog/${storeId}`);
}

export async function loadUI(){
  return await safeFetchJson(`${API_BASE}/api/ui`);
}

export async function loadStores(){
  return await safeFetchJson(`${API_BASE}/api/stores`);
}
