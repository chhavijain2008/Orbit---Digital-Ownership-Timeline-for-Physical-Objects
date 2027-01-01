import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { ethers } from 'ethers';
import { createStore } from './server/store.js';
import { createChain } from './server/chain.js';
import { createPinata } from './server/pinata.js';
import { createPassportRouter } from './server/passportRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (req.path === '/api/health-score/analyze') {
    return express.json({ limit: '8mb' })(req, res, next);
  }
  // Invoice and repair documents are sent base64 encoded (max 3 x 5 MB).
  if (req.path.startsWith('/api/passports')) return express.json({ limit: '21mb' })(req, res, next);
  return express.json({ limit: '32kb' })(req, res, next);
});

const geminiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// Lightweight per-process abuse guard for the public search endpoints. Use a shared limiter
// (for example Redis) when deploying multiple server instances.
const requestBuckets = new Map();
app.use('/api/orbit/', (req, res, next) => {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const bucket = requestBuckets.get(key) || { start: now, count: 0 };
  if (now - bucket.start > 60_000) { bucket.start = now; bucket.count = 0; }
  bucket.count += 1;
  requestBuckets.set(key, bucket);
  if (bucket.count > 12) return res.status(429).json({ error: 'Too many searches in a short period. Please wait a minute and try again.' });
  next();
});

const API_URL = 'https://api.search.tinyfish.ai';
const MAX_QUERY_LENGTH = 600;

function cleanText(value, max = 180) {
  return typeof value === 'string' ? value.replace(/[<>]/g, '').trim().slice(0, max) : '';
}

function validateItem(item) {
  if (!item || typeof item !== 'object') return null;
  const brand = cleanText(item.brand, 100);
  const model = cleanText(item.model, 120);
  const name = cleanText(item.name, 180);
  const category = cleanText(item.category, 100);
  const condition = cleanText(item.condition, 50);
  const manufactureYear = Number(item.manufactureYear);
  if (!brand || !model || !name) return null;
  return { brand, model, name, category, condition, manufactureYear: Number.isFinite(manufactureYear) ? manufactureYear : undefined };
}

async function tinyFishSearch({ query, purpose, domains }) {
  if (!process.env.TINYFISH_API_KEY) {
    const error = new Error('TinyFish is not configured yet. Add TINYFISH_API_KEY to your server .env file.');
    error.status = 503;
    throw error;
  }
  const params = new URLSearchParams({ query: query.slice(0, MAX_QUERY_LENGTH), location: 'IN', language: 'en', purpose });
  if (domains) params.set('include_domains', domains);
  const response = await fetch(`${API_URL}?${params.toString()}`, {
    method: 'GET',
    headers: { 'X-API-Key': process.env.TINYFISH_API_KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(response.status === 401 ? 'TinyFish API key is invalid. Check TINYFISH_API_KEY.' : response.status === 402 ? 'TinyFish daily allowance or wallet limit reached. Check your TinyFish account.' : response.status === 429 ? 'TinyFish rate limit reached. Wait a moment and try again.' : `TinyFish search failed (${response.status}).`);
    error.status = response.status === 401 ? 503 : response.status === 429 ? 429 : 502;
    throw error;
  }
  const results = Array.isArray(data.results) ? data.results : [];
  return {
    query: cleanText(data.query || query, MAX_QUERY_LENGTH),
    total_results: Number(data.total_results) || results.length,
    results: results.slice(0, 6).map((r) => ({
      title: cleanText(r.title || r.url || 'Search result', 300),
      snippet: cleanText(r.snippet || '', 700),
      url: typeof r.url === 'string' ? r.url : '',
      site_name: cleanText(r.site_name || '', 120),
      priceMention: ((`${r.title || ''} ${r.snippet || ''}`).match(/(?:₹|INR\s?|Rs\.?\s?|\$|USD\s?)\s?\d[\d,]*(?:\.\d{1,2})?/i) || [])[0] || '',
      position: Number(r.position) || undefined,
    })).filter((r) => /^https?:\/\//i.test(r.url)),
  };
}

app.get('/api/health', (_req, res) =>
  res.json({
    ok: true,
    tinyfishConfigured: Boolean(process.env.TINYFISH_API_KEY),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    pinataConfigured: Boolean(process.env.PINATA_JWT && /^[a-f0-9]{64}$/i.test(process.env.ORBIT_DOCUMENT_ENCRYPTION_KEY || '')),
    alchemyConfigured: Boolean(process.env.ALCHEMY_SEPOLIA_RPC_URL),
    lifecycleRpcConfigured: Boolean(process.env.LIFECYCLE_RPC_URL || process.env.ALCHEMY_SEPOLIA_RPC_URL || process.env.SEPOLIA_RPC_URL),
  })
);

app.post('/api/orbit/market-value', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'This item needs a brand, model, and name before it can be valued.' });
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [amazon, ebay] = await Promise.all([
      tinyFishSearch({ query: `${identity} ${item.condition} price listing`, purpose: 'Find current comparable product listings and asking prices for a physical item being considered for resale.', domains: 'amazon.in' }),
      tinyFishSearch({ query: `${identity} ${item.condition} price listing`, purpose: 'Find current comparable product listings and asking prices for a physical item being considered for resale.', domains: 'ebay.com' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model, condition: item.condition }, marketplaces: [amazon, ebay], searchedAt: new Date().toISOString() });
  } catch (error) {
    console.error('[TinyFish market-value]', error);
    res.status(error.status || 502).json({ error: error.message || 'Market search failed. Please try again.' });
  }
});

app.post('/api/orbit/trust-scan', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'This item needs a brand, model, and name before a trust scan can run.' });
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [recalls, defects, authenticity] = await Promise.all([
      tinyFishSearch({
        query: `${identity} product recall safety notice official manufacturer`,
        purpose: 'Find official manufacturer or government recall and safety notices relevant to this exact product model. Prefer official sources and clearly distinguish matching model evidence from general results.',
        domains: 'consumer.ftc.gov;recalls.gov;consumeraffairs.nic.in',
      }),
      tinyFishSearch({
        query: `${identity} known issues common defects reliability reports`,
        purpose: 'Find credible reports of known defects or recurring issues for this product model. Prefer manufacturer notices, reputable repair sources, and established publications; do not treat forum anecdotes as confirmed facts.',
      }),
      tinyFishSearch({
        query: `${identity} official authenticity verification counterfeit warning manufacturer`,
        purpose: 'Find official manufacturer guidance for verifying product authenticity and credible counterfeit alerts for this model or brand. Do not claim that a specific physical item is genuine or counterfeit based on search results alone.',
      }),
    ]);
    res.json({
      item: { brand: item.brand, model: item.model, name: item.name, category: item.category, manufactureYear: item.manufactureYear },
      checks: [
        { id: 'recalls', label: 'Recalls & safety notices', results: recalls.results },
        { id: 'defects', label: 'Known issues & defect reports', results: defects.results },
        { id: 'authenticity', label: 'Authenticity guidance', results: authenticity.results },
      ],
      searchedAt: new Date().toISOString(),
      disclaimer: 'These are web-sourced signals, not a certification. Verify exact model/serial applicability with the manufacturer or relevant authority. No search results does not prove an item is risk-free.',
    });
  } catch (error) {
    console.error('[TinyFish trust-scan]', error);
    res.status(error.status || 502).json({ error: error.message || 'Trust scan failed. Please try again.' });
  }
});

app.post('/api/orbit/repair-search', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'This item needs a brand, model, and name before repair resources can be found.' });
  const issue = cleanText(req.body?.issue, 240);
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [manuals, parts] = await Promise.all([
      tinyFishSearch({ query: `${identity} official support repair manual service manual${issue ? ` ${issue}` : ''}`, purpose: 'Find official manufacturer support pages, service manuals, and model-specific repair documentation. Prefer manufacturer domains and authoritative sources.' }),
      tinyFishSearch({ query: `${identity} compatible replacement spare parts part number${issue ? ` ${issue}` : ''}`, purpose: 'Find model-specific spare parts and replacement components. Surface product pages and part-number evidence; do not assume compatibility from generic listings.' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model }, issue, manuals: manuals.results, parts: parts.results, searchedAt: new Date().toISOString() });
  } catch (error) {
    console.error('[TinyFish repair-search]', error);
    res.status(error.status || 502).json({ error: error.message || 'Repair search failed. Please try again.' });
  }
});


// Additional ORBIT Intelligence Hub modules. All TinyFish calls remain server-side.
app.post('/api/orbit/warranty-support', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'Add the item brand, model, and name first.' });
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [warranty, support, service] = await Promise.all([
      tinyFishSearch({ query: `${identity} official warranty coverage check`, purpose: 'Find official manufacturer warranty terms and warranty-check guidance for this product model. Do not infer this individual item is covered.', domains: 'support.apple.com;hp.com;lenovo.com;dell.com;sony.com;canon-europe.com;nikon.com;consumer.ftc.gov' }),
      tinyFishSearch({ query: `${identity} official product support contact repair`, purpose: 'Find official manufacturer support and repair contact pages for this exact model.' }),
      tinyFishSearch({ query: `${item.brand} authorized service center India ${item.category}`, purpose: 'Find official authorized service-centre locator pages for this brand in India.' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model, name: item.name }, checks: [
      { id: 'warranty', label: 'Warranty terms & coverage checks', results: warranty.results },
      { id: 'support', label: 'Official support & repair', results: support.results },
      { id: 'service', label: 'Authorized service locations', results: service.results },
    ], searchedAt: new Date().toISOString(), disclaimer: 'Search results are guidance only. Coverage depends on purchase date, region, proof of purchase, and serial-specific eligibility; confirm with the manufacturer.' });
  } catch (error) { console.error('[TinyFish warranty-support]', error); res.status(error.status || 502).json({ error: error.message || 'Warranty search failed.' }); }
});

app.post('/api/orbit/price-trends', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'Add the item brand, model, and name first.' });
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [current, trend] = await Promise.all([
      tinyFishSearch({ query: `${identity} used refurbished resale price India current listings`, purpose: 'Find current resale asking prices and comparable listings for this model. Results are asking prices, not confirmed sale prices.' }),
      tinyFishSearch({ query: `${identity} resale value price history price drop used market`, purpose: 'Find credible price history, depreciation, or resale-demand evidence for this model. If no historical dataset is found, report that limitation rather than inventing a trend.' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model, condition: item.condition }, checks: [
      { id: 'current', label: 'Current resale listings', results: current.results },
      { id: 'trend', label: 'Price history & demand signals', results: trend.results },
    ], searchedAt: new Date().toISOString(), disclaimer: 'Search snapshots are not a time series or verified sold-price feed. Price movement cannot be calculated reliably without comparable historical observations.' });
  } catch (error) { console.error('[TinyFish price-trends]', error); res.status(error.status || 502).json({ error: error.message || 'Price trend search failed.' }); }
});

app.post('/api/orbit/repair-decision', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'Add the item brand, model, and name first.' });
  const issue = cleanText(req.body?.issue, 240);
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [repair, resale] = await Promise.all([
      tinyFishSearch({ query: `${identity} ${issue} repair cost estimate service price India`, purpose: 'Find model- and issue-relevant repair cost estimates from repair providers. Treat prices as indicative and verify with a technician.' }),
      tinyFishSearch({ query: `${identity} used refurbished resale price India`, purpose: 'Find current comparable resale asking prices to help compare repair and replacement options.' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model, name: item.name, condition: item.condition }, issue, checks: [
      { id: 'repair', label: 'Repair cost evidence', results: repair.results },
      { id: 'resale', label: 'Resale / replacement value clues', results: resale.results },
    ], searchedAt: new Date().toISOString(), disclaimer: 'This is a comparison aid, not a definitive financial recommendation. Search snippets may omit costs; obtain a repair quote and compare like-for-like replacement prices before deciding.' });
  } catch (error) { console.error('[TinyFish repair-decision]', error); res.status(error.status || 502).json({ error: error.message || 'Repair-vs-replace analysis failed.' }); }
});

app.post('/api/orbit/recovery-options', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'Add the item brand, model, and name first.' });
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [tradein, refurbish, recycle] = await Promise.all([
      tinyFishSearch({ query: `${identity} official trade in buyback exchange India`, purpose: 'Find legitimate manufacturer or established retailer trade-in and buyback options relevant to this item.' }),
      tinyFishSearch({ query: `${identity} refurbished resale repair reuse India`, purpose: 'Find credible refurbish, repair, reuse, or second-hand resale routes for this item.' }),
      tinyFishSearch({ query: `${item.category || item.name} authorized e-waste recycling take back India official`, purpose: 'Find responsible official take-back, e-waste recycling, or material recovery options relevant to this item category in India.', domains: 'cpcb.nic.in;moef.gov.in' }),
    ]);
    res.json({ item: { brand: item.brand, model: item.model, name: item.name, category: item.category }, checks: [
      { id: 'tradein', label: 'Trade-in & buyback', results: tradein.results },
      { id: 'refurbish', label: 'Repair, refurbish & reuse', results: refurbish.results },
      { id: 'recycle', label: 'Responsible recycling & take-back', results: recycle.results },
    ], searchedAt: new Date().toISOString(), disclaimer: 'Confirm eligibility, fees, data-wiping requirements, and local acceptance directly with the provider. Do not dispose of electronics in general household waste.' });
  } catch (error) { console.error('[TinyFish recovery-options]', error); res.status(error.status || 502).json({ error: error.message || 'Recovery search failed.' }); }
});


app.post('/api/orbit/buyer-recommendation', async (req, res) => {
  const item = validateItem(req.body?.item);
  if (!item) return res.status(400).json({ error: 'Add the item brand, model, and name before requesting a recommendation.' });
  const lifecycle = Array.isArray(req.body?.lifecycle) ? req.body.lifecycle.slice(0, 20) : [];
  const identity = `${item.brand} ${item.model} ${item.name}`.replace(/\s+/g, ' ').trim();
  try {
    const [reviews, prices, issues, support] = await Promise.all([
      tinyFishSearch({ query: `${identity} long term review common problems reliability`, purpose: 'Find credible reviews and recurring reliability concerns for a buyer evaluating this exact product model.' }),
      tinyFishSearch({ query: `${identity} used price refurbished price India`, purpose: 'Find current comparable asking prices to estimate a reasonable used-product price range.' }),
      tinyFishSearch({ query: `${identity} known defects recalls complaints repair costs`, purpose: 'Find credible known defects, recalls, complaints, and repair cost evidence. Prefer official sources for recalls.' }),
      tinyFishSearch({ query: `${identity} official warranty support specifications`, purpose: 'Find official manufacturer support, warranty and specification information.' }),
    ]);
    const sources = [
      { label: 'Reviews & reliability', results: reviews.results },
      { label: 'Price evidence', results: prices.results },
      { label: 'Risks & repair signals', results: issues.results },
      { label: 'Official support', results: support.results },
    ];
    const evidence = sources.flatMap(group => group.results.map(r => ({ category: group.label, title: r.title, snippet: r.snippet, url: r.url }))).slice(0, 20);
    const evidenceSummary = JSON.stringify({ item, lifecycle: lifecycle.map(e => ({ type: e.type, title: e.title, description: e.description, hasTransactionReference: Boolean(e.hasTransactionReference), hasSupportingEvidence: Boolean(e.hasSupportingEvidence) })), evidence });
    let recommendation;
    if (process.env.GEMINI_API_KEY) {
      const prompt = `You are ORBIT's cautious buyer-advice assistant. Use ONLY the supplied item, lifecycle summary, and web evidence. Do not invent facts or prices. Distinguish user-reported lifecycle events from transaction-referenced events and supporting evidence. If evidence is weak, say so. Return valid JSON with fields verdict (one of "BUY", "BUY WITH CAUTION", "AVOID", "INSUFFICIENT EVIDENCE"), summary, reasons (array of 3 short strings), risks (array of strings), priceGuidance (string), confidence ("Low"|"Medium"|"High"), nextSteps (array of strings). High confidence requires multiple relevant credible sources. No result does not mean no risk. Data: ${evidenceSummary}`;
      const aiResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
        signal: AbortSignal.timeout(25000),
      });
      const aiData = await aiResponse.json().catch(() => ({}));
      if (aiResponse.ok) {
        const raw = aiData.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
        try { recommendation = JSON.parse(raw.replace(/^```json\s*/i, '').replace(/\s*```$/, '')); } catch {}
      } else console.error('[Buyer recommendation AI]', aiData.error?.message || aiResponse.status);
    }
    if (!recommendation) {
      const count = evidence.length;
      const hasRisk = issues.results.length > 0;
      recommendation = {
        verdict: count >= 4 ? 'BUY WITH CAUTION' : 'INSUFFICIENT EVIDENCE',
        summary: count >= 4 ? 'Research surfaced relevant information, but review the source evidence and inspect the item before purchase.' : 'There is not enough relevant web evidence to responsibly recommend buying or avoiding this item.',
        reasons: [`Collected ${count} relevant source result(s) across ${sources.length} research areas.`, `Lifecycle contains ${lifecycle.length} recorded event(s); records without transaction references or documents are not independently verified.`, hasRisk ? 'Potential risk/repair sources were found; review them individually.' : 'No risk result was surfaced, which does not establish that the item is risk-free.'],
        risks: issues.results.length ? issues.results.slice(0, 3).map(r => r.title) : ['No conclusive risk assessment is available from the search results.'],
        priceGuidance: prices.results.length ? 'Compare the asking prices in the Price evidence section; these are not confirmed sale prices.' : 'No reliable comparable price range was found.',
        confidence: count >= 8 ? 'Medium' : 'Low',
        nextSteps: ['Compare the exact model and condition with the cited listings.', 'Ask the seller for purchase and repair invoices.', 'Verify warranty, serial number and any recall directly with the manufacturer.'],
      };
    }
    res.json({ item: { brand: item.brand, model: item.model, name: item.name, condition: item.condition }, recommendation, sources, sourceCount: evidence.length, aiGenerated: Boolean(process.env.GEMINI_API_KEY), searchedAt: new Date().toISOString(), disclaimer: 'This is decision support, not proof of authenticity or a guarantee. Web results may be incomplete; verify important claims directly.' });
  } catch (error) {
    console.error('[TinyFish buyer-recommendation]', error);
    res.status(error.status || 502).json({ error: error.message || 'Buyer research could not be completed.' });
  }
});

// Lifecycle passports: off-chain records + on-chain commitments (see BLOCKCHAIN_PASSPORT.md).
const pinata = createPinata();

app.use('/api/passports', createPassportRouter({
  pinata,
  store: createStore(path.resolve(__dirname, process.env.ORBIT_DATA_DIR || '.orbit-data')),
  chain: createChain({
    rpcUrl: process.env.LIFECYCLE_RPC_URL || process.env.ALCHEMY_SEPOLIA_RPC_URL || process.env.SEPOLIA_RPC_URL,
    privateKey: process.env.LIFECYCLE_PRIVATE_KEY,
    address: process.env.LIFECYCLE_CONTRACT_ADDRESS,
    confirmations: Number(process.env.LIFECYCLE_CONFIRMATIONS) || 1,
  }),
  tinyFishSearch,
  walletFromRequest,
  publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
  demoTools: process.env.ORBIT_DEMO_TOOLS === 'true',
}));

/** Wallet address of a signed-in (signature-verified) session, or null. */
function walletFromRequest(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) return null;
  const session = walletSessions.get(hashSessionToken(auth.slice(7).trim()));
  return session && session.expiresAt > Date.now() ? session.address : null;
}

// =============================================================================
// ORBIT P2P Marketplace Connection & Negotiation Server Validation Layer
// =============================================================================
function normalizeAddr(addr) {
  return typeof addr === 'string' ? addr.trim().toLowerCase() : '';
}

function isValidEthAddress(addr) {
  return /^0x[a-fA-F0-9]{40}$/.test(typeof addr === 'string' ? addr.trim() : '');
}

function normalizeListingStatusServer(status) {
  if (status === 'ACTIVE') return 'AVAILABLE';
  if (status === 'CANCELLED') return 'WITHDRAWN';
  return status;
}

app.post('/api/marketplace/validate-listing-action', (req, res) => {
  const { action, actorAddress, ownerAddress, listingStatus, priceEth, objectStatus } = req.body || {};
  const actor = normalizeAddr(actorAddress);
  const owner = normalizeAddr(ownerAddress);
  if (!isValidEthAddress(actor)) {
    return res.status(400).json({ error: 'A valid wallet address is required.' });
  }
  if (!owner || actor !== owner) {
    return res.status(403).json({ error: 'Authorization failed: only the registered object owner can perform this action.' });
  }

  if (action === 'LIST') {
    if (objectStatus !== 'ACTIVE' && objectStatus !== 'RECOVERED') {
      return res.status(400).json({ error: 'Only an ACTIVE or RECOVERED object passport can be listed for resale.' });
    }
    const parsedPrice = Number(priceEth);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 10000) {
      return res.status(400).json({ error: 'Enter a valid asking price between 0.0001 and 10,000 ETH.' });
    }
    return res.json({
      valid: true,
      priceEth: parsedPrice.toFixed(4),
      status: 'AVAILABLE',
      timestamp: new Date().toISOString(),
    });
  }

  const normalizedStatus = normalizeListingStatusServer(listingStatus);
  if (action === 'WITHDRAW') {
    if (normalizedStatus === 'SOLD' || normalizedStatus === 'WITHDRAWN') {
      return res.status(409).json({ error: `Cannot withdraw a listing that is already ${normalizedStatus}.` });
    }
    return res.json({ valid: true, status: 'WITHDRAWN', timestamp: new Date().toISOString() });
  }

  if (action === 'COMPLETE_SALE') {
    if (normalizedStatus === 'SOLD' || normalizedStatus === 'WITHDRAWN') {
      return res.status(409).json({ error: `Listing is already ${normalizedStatus}.` });
    }
    return res.json({ valid: true, status: 'SOLD', timestamp: new Date().toISOString() });
  }

  return res.status(400).json({ error: 'Unsupported listing action.' });
});

app.post('/api/marketplace/validate-connection', (req, res) => {
  const { listing, buyerAddress, buyerName, introMessage } = req.body || {};
  const buyer = normalizeAddr(buyerAddress);
  const seller = normalizeAddr(listing?.sellerAddress);

  if (!isValidEthAddress(buyer) || !isValidEthAddress(seller)) {
    return res.status(400).json({ error: 'Valid buyer and seller wallet addresses are required.' });
  }
  if (buyer === seller) {
    return res.status(400).json({ error: 'You cannot initiate a connection or conversation with yourself.' });
  }

  const normalizedStatus = normalizeListingStatusServer(listing?.status);
  if (normalizedStatus === 'SOLD' || normalizedStatus === 'WITHDRAWN') {
    return res.status(409).json({ error: `This listing is ${normalizedStatus.toLowerCase()} and no longer accepting connection requests.` });
  }

  const cleanIntro = cleanText(introMessage || '', 480);
  const cleanBuyerName = cleanText(buyerName || 'Prospective Buyer', 100) || 'Prospective Buyer';

  return res.json({
    valid: true,
    buyerName: cleanBuyerName,
    introMessage: cleanIntro,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/marketplace/validate-connection-response', (req, res) => {
  const { decision, actorAddress, connection, listingStatus } = req.body || {};
  const actor = normalizeAddr(actorAddress);
  const seller = normalizeAddr(connection?.sellerAddress);

  if (!isValidEthAddress(actor) || actor !== seller) {
    return res.status(403).json({ error: 'Only the registered listing owner can accept or decline connection requests.' });
  }
  if (decision !== 'ACCEPTED' && decision !== 'DECLINED') {
    return res.status(400).json({ error: 'Decision must be ACCEPTED or DECLINED.' });
  }
  const normalizedStatus = normalizeListingStatusServer(listingStatus);
  if (normalizedStatus === 'SOLD' || normalizedStatus === 'WITHDRAWN') {
    return res.status(409).json({ error: `Listing is ${normalizedStatus.toLowerCase()}; connection status can no longer change.` });
  }
  if (connection?.status !== 'PENDING') {
    return res.status(409).json({ error: 'This connection request has already been responded to.' });
  }

  return res.json({
    valid: true,
    status: decision,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/marketplace/validate-message', (req, res) => {
  const { conversation, senderAddress, text, listingStatus } = req.body || {};
  const sender = normalizeAddr(senderAddress);
  const buyer = normalizeAddr(conversation?.buyerAddress);
  const seller = normalizeAddr(conversation?.sellerAddress);

  if (!isValidEthAddress(sender)) {
    return res.status(400).json({ error: 'Valid sender address required.' });
  }
  if (sender !== buyer && sender !== seller) {
    return res.status(403).json({ error: 'Access denied: you are not a participant in this private conversation.' });
  }

  const normalizedStatus = normalizeListingStatusServer(listingStatus);
  if (normalizedStatus === 'SOLD' || normalizedStatus === 'WITHDRAWN' || conversation?.status === 'CLOSED') {
    return res.status(409).json({ error: 'This listing is closed; new messages cannot be sent.' });
  }

  const cleanBody = cleanText(text, 980);
  if (!cleanBody) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  return res.json({
    valid: true,
    senderRole: sender === buyer ? 'BUYER' : 'SELLER',
    text: cleanBody,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/marketplace/validate-offer', (req, res) => {
  const { action, actorAddress, conversation, activeOffer, amountEth, note, listingStatus } = req.body || {};
  const actor = normalizeAddr(actorAddress);
  const buyer = normalizeAddr(conversation?.buyerAddress);
  const seller = normalizeAddr(conversation?.sellerAddress);

  if (!isValidEthAddress(actor)) {
    return res.status(400).json({ error: 'Valid participant address required.' });
  }
  if (actor !== buyer && actor !== seller) {
    return res.status(403).json({ error: 'Authorization failed: only the conversation buyer or seller can negotiate.' });
  }

  const normalizedListing = normalizeListingStatusServer(listingStatus);
  if (normalizedListing === 'SOLD' || normalizedListing === 'WITHDRAWN') {
    return res.status(409).json({ error: `Negotiation closed because this listing is ${normalizedListing}.` });
  }

  const actorRole = actor === buyer ? 'BUYER' : 'SELLER';
  const cleanNote = cleanText(note || '', 480);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 72 * 60 * 60 * 1000).toISOString();

  if (action === 'SUBMIT') {
    if (activeOffer && (activeOffer.status === 'PENDING' || activeOffer.status === 'COUNTEROFFER_RECEIVED')) {
      if (new Date(activeOffer.expiresAt).getTime() > now.getTime()) {
        return res.status(409).json({ error: 'Resolve, counter, or withdraw the current active offer before submitting a new one.' });
      }
    }
    const parsedAmount = Number(amountEth);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10000) {
      return res.status(400).json({ error: 'Offer amount must be between 0.0001 and 10,000 ETH.' });
    }
    return res.json({
      valid: true,
      actorRole,
      amountEth: parsedAmount.toFixed(4),
      note: cleanNote,
      expiresAt,
      timestamp: now.toISOString(),
    });
  }

  if (!activeOffer) {
    return res.status(404).json({ error: 'Target offer not found.' });
  }
  if (activeOffer.status !== 'PENDING' && activeOffer.status !== 'COUNTEROFFER_RECEIVED') {
    return res.status(409).json({ error: `This offer is already ${activeOffer.status.toLowerCase()}.` });
  }
  if (new Date(activeOffer.expiresAt).getTime() <= now.getTime()) {
    return res.status(409).json({ error: 'This offer has expired. Please submit a new offer.' });
  }

  const proposer = normalizeAddr(activeOffer.proposedByAddress);

  if (action === 'WITHDRAW') {
    if (actor !== proposer) {
      return res.status(403).json({ error: 'Only the party who sent this offer can withdraw it.' });
    }
    return res.json({ valid: true, actorRole, status: 'WITHDRAWN', timestamp: now.toISOString() });
  }

  if (actor === proposer) {
    return res.status(403).json({ error: 'You cannot accept, reject, or counter your own offer.' });
  }

  if (action === 'ACCEPT') {
    return res.json({
      valid: true,
      actorRole,
      status: 'ACCEPTED',
      agreedPriceEth: Number(activeOffer.amountEth).toFixed(4),
      timestamp: now.toISOString(),
    });
  }

  if (action === 'REJECT') {
    return res.json({
      valid: true,
      actorRole,
      status: 'REJECTED',
      note: cleanNote,
      timestamp: now.toISOString(),
    });
  }

  if (action === 'COUNTER') {
    const parsedAmount = Number(amountEth);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10000) {
      return res.status(400).json({ error: 'Counteroffer amount must be between 0.0001 and 10,000 ETH.' });
    }
    if (Number(parsedAmount.toFixed(4)) === Number(Number(activeOffer.amountEth).toFixed(4))) {
      return res.status(400).json({ error: 'Counteroffer amount should differ from the current offer—or accept the offer directly.' });
    }
    return res.json({
      valid: true,
      actorRole,
      amountEth: parsedAmount.toFixed(4),
      note: cleanNote,
      expiresAt,
      timestamp: now.toISOString(),
    });
  }

  return res.status(400).json({ error: 'Invalid negotiation action.' });
});

// =============================================================================
// ORBIT Advanced Protocol Routes (Features 1, 2, 3, 4, 6)
// =============================================================================
const ALLOWED_CREDENTIALS = new Set([
  'VERIFIED_OWNER',
  'TRUSTED_SELLER',
  'VERIFIED_REPAIR_PARTNER',
  'AUTHENTICITY_CONTRIBUTOR',
  'RESPONSIBLE_OBJECT_HANDLER',
  'RELIABLE_RECOVERY_CONTRIBUTOR',
]);

function getConditionBand(score) {
  if (score >= 85) return 'Excellent';
  if (score >= 70) return 'Good';
  if (score >= 50) return 'Moderate';
  if (score >= 30) return 'Needs Attention';
  return 'Critical';
}

// Feature 1: Validate repair attestation submission & prevent unauthorized verified claims
app.post('/api/attestations/validate', (req, res) => {
  const { objectId, actorAddress, isAuthorizedProvider, repairDescription, componentsReplaced, repairDate, authenticityStatus } = req.body || {};
  const cleanObjectId = cleanText(objectId, 128);
  const cleanDesc = cleanText(repairDescription, 1000);
  const actor = normalizeAddr(actorAddress);

  if (!cleanObjectId || !cleanDesc || !isValidEthAddress(actor)) {
    return res.status(400).json({ error: 'Valid objectId, repair description, and wallet address are required.' });
  }
  const normalizedStatus = ['AUTHENTIC', 'REPAIRED_VERIFIED', 'PENDING_INSPECTION', 'FLAGGED'].includes(authenticityStatus)
    ? authenticityStatus
    : 'PENDING_INSPECTION';
  if (!isAuthorizedProvider && (normalizedStatus === 'AUTHENTIC' || normalizedStatus === 'REPAIRED_VERIFIED')) {
    return res.status(403).json({
      error: 'Only authorized repair centres or manufacturers can issue verified authenticity attestations. Submit as PENDING_INSPECTION for review.',
    });
  }

  const parsedComponents = Array.isArray(componentsReplaced)
    ? componentsReplaced.map(c => cleanText(String(c), 100)).filter(Boolean).slice(0, 20)
    : [];
  const repairEpoch = Number.isFinite(Date.parse(repairDate)) ? Math.floor(Date.parse(repairDate) / 1000) : Math.floor(Date.now() / 1000);

  // Encode payload according to ORBIT EAS Schema
  const abiCoder = ethers.AbiCoder.defaultAbiCoder();
  const encodedData = abiCoder.encode(
    ['string', 'address', 'string', 'string', 'uint64', 'bool', 'string'],
    [cleanObjectId, ethers.getAddress(actor), cleanDesc, parsedComponents.join(', '), repairEpoch, Boolean(isAuthorizedProvider), normalizedStatus]
  );
  const payloadDigest = ethers.keccak256(encodedData);

  return res.json({
    valid: true,
    objectId: cleanObjectId,
    serviceCenterAddress: ethers.getAddress(actor),
    repairDescription: cleanDesc,
    componentsReplaced: parsedComponents,
    repairDateIso: new Date(repairEpoch * 1000).toISOString(),
    providerVerified: Boolean(isAuthorizedProvider),
    authenticityStatus: normalizedStatus,
    encodedData,
    payloadDigest,
  });
});

// Feature 2: Validate Soulbound credential issuance (blocks self-issuance)
app.post('/api/reputation/validate-issuance', (req, res) => {
  const { issuerAddress, recipientAddress, credentialType, evidenceSummary, issuerAuthorized } = req.body || {};
  const issuer = normalizeAddr(issuerAddress);
  const recipient = normalizeAddr(recipientAddress);

  if (!isValidEthAddress(issuer) || !isValidEthAddress(recipient)) {
    return res.status(400).json({ error: 'Valid issuer and recipient wallet addresses are required.' });
  }
  if (!issuerAuthorized) {
    return res.status(403).json({ error: 'Caller is not an authorized ORBIT credential issuing authority.' });
  }
  if (issuer === recipient) {
    return res.status(403).json({ error: 'Self-issuance is strictly prohibited. A distinct issuing authority must verify eligibility.' });
  }
  if (!ALLOWED_CREDENTIALS.has(credentialType)) {
    return res.status(400).json({ error: 'Invalid credential type requested.' });
  }
  const cleanSummary = cleanText(evidenceSummary, 600);
  if (!cleanSummary || cleanSummary.length < 10) {
    return res.status(400).json({ error: 'Verified eligibility evidence summary (min 10 chars) is required.' });
  }
  const evidenceHash = ethers.keccak256(
    ethers.toUtf8Bytes(JSON.stringify({ recipient: ethers.getAddress(recipient), credentialType, evidenceSummary: cleanSummary }))
  );

  return res.json({
    valid: true,
    issuerAddress: ethers.getAddress(issuer),
    recipientAddress: ethers.getAddress(recipient),
    credentialType,
    evidenceHash,
    validatedAt: new Date().toISOString(),
  });
});

// Feature 3: Real cryptographic EIP-191 signature verification (ecrecover) for Multi-Sig approvals
app.post('/api/multisig/verify-signature', (req, res) => {
  const { message, signature, expectedSigner, authorizedSigners } = req.body || {};
  if (typeof message !== 'string' || message.length < 10 || message.length > 4000) {
    return res.status(400).json({ error: 'Canonical approval message is required.' });
  }
  if (typeof signature !== 'string' || !/^0x[a-fA-F0-9]{130}$/.test(signature)) {
    return res.status(400).json({ error: 'A valid 65-byte EIP-191 hex signature from MetaMask is required.' });
  }
  if (!isValidEthAddress(expectedSigner)) {
    return res.status(400).json({ error: 'Valid expected signer wallet address is required.' });
  }

  try {
    const recovered = ethers.verifyMessage(message, signature);
    const recoveredLower = recovered.toLowerCase();
    const expectedLower = expectedSigner.trim().toLowerCase();

    if (recoveredLower !== expectedLower) {
      return res.status(403).json({
        error: `Signature recovery mismatch: signed by ${recovered.slice(0, 6)}...${recovered.slice(-4)}, expected ${expectedSigner.slice(0, 6)}...${expectedSigner.slice(-4)}.`,
        recoveredAddress: recovered,
      });
    }

    if (Array.isArray(authorizedSigners) && authorizedSigners.length > 0) {
      const normalizedSet = new Set(authorizedSigners.map(normalizeAddr));
      if (!normalizedSet.has(recoveredLower)) {
        return res.status(403).json({
          error: `Recovered address ${recovered} is not an authorized signer on this vault.`,
          recoveredAddress: recovered,
        });
      }
    }

    return res.json({
      valid: true,
      recoveredAddress: recovered,
      signatureHash: ethers.keccak256(signature),
      verifiedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(400).json({ error: `Cryptographic signature verification failed: ${err?.message || 'invalid signature'}` });
  }
});

// Feature 4: Standard ERC-721 metadata JSON endpoint for MetaMask & explorers
app.get('/api/nft-metadata/:assetId', (req, res) => {
  const assetId = cleanText(req.params.assetId, 128);
  const name = cleanText(String(req.query.name || `ORBIT Passport (${assetId})`), 160);
  const brand = cleanText(String(req.query.brand || 'ORBIT'), 80);
  const category = cleanText(String(req.query.category || 'Physical Asset'), 80);
  const condition = cleanText(String(req.query.condition || 'Verified'), 60);
  const orbitId = cleanText(String(req.query.orbitId || assetId.toUpperCase()), 64);
  const rawImage = typeof req.query.image === 'string' ? req.query.image : '';
  const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`;
  let image = `${origin}/images/hardware_digital_tag_1790456040000.jpg`;
  if (/^https?:\/\//i.test(rawImage)) {
    image = rawImage;
  } else if (rawImage.startsWith('/images/') && !rawImage.includes('..')) {
    image = `${origin}${rawImage}`;
  }

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    name: `${orbitId} — ${name}`,
    description: `ORBIT Physical Object Digital Passport (ERC-721) binding hardware provenance, tamper-evident lifecycle events, and verified recovery custody.`,
    image,
    external_url: `${origin}/?orbit=${encodeURIComponent(assetId)}`,
    attributes: [
      { trait_type: 'ORBIT ID', value: orbitId },
      { trait_type: 'Brand', value: brand },
      { trait_type: 'Category', value: category },
      { trait_type: 'Condition', value: condition },
      { trait_type: 'Standard', value: 'ERC-721' },
    ],
  });
});

// Feature 6: Object Condition & Health Score (real Gemini Vision via Interactions API when available)
app.post('/api/health-score/analyze', async (req, res) => {
  const { object, inputs, photos, mode } = req.body || {};
  const objName = cleanText(object?.name || '', 160);
  const brand = cleanText(object?.brand || '', 100);
  const model = cleanText(object?.model || '', 120);
  const category = cleanText(object?.category || '', 100);
  const manufactureYear = Number(object?.manufactureYear) || new Date().getFullYear();

  if (!objName || !brand) {
    return res.status(400).json({ error: 'Object name and brand are required for condition assessment.' });
  }

  const ageYears = Math.max(0, new Date().getFullYear() - manufactureYear);
  const usageFrequency = ['LIGHT', 'MODERATE', 'HEAVY', 'PROFESSIONAL_DAILY'].includes(inputs?.usageFrequency)
    ? inputs.usageFrequency
    : 'MODERATE';
  const physicalIndicator = ['PRISTINE', 'MINOR_WEAR', 'VISIBLE_DAMAGE', 'SEVERE_WEAR'].includes(inputs?.physicalIndicator)
    ? inputs.physicalIndicator
    : 'MINOR_WEAR';
  const reportedDefects = cleanText(inputs?.reportedDefects || '', 800);
  const repairCount = Math.max(0, Math.min(200, Number(inputs?.repairCount) || 0));
  const verifiedRepairCount = Math.max(0, Math.min(200, Number(inputs?.verifiedRepairCount) || 0));
  const maintenanceCompleted = Math.max(0, Math.min(200, Number(inputs?.maintenanceCompleted) || 0));
  const overdueMaintenance = Math.max(0, Math.min(50, Number(inputs?.overdueMaintenance) || 0));
  const warrantyStatus = cleanText(inputs?.warrantyStatus || 'UNKNOWN', 40);

  const safePhotos = Array.isArray(photos)
    ? photos
        .slice(0, 3)
        .filter(
          p =>
            p &&
            typeof p.data === 'string' &&
            p.data.length > 50 &&
            p.data.length < 3_000_000 &&
            ['image/jpeg', 'image/png', 'image/webp'].includes(p.mimeType)
        )
    : [];

  // Deterministic Rule-Based Engine (transparent, NEVER pretended as AI)
  if (mode === 'RULE_BASED') {
    const physicalBase =
      physicalIndicator === 'PRISTINE' ? 96 : physicalIndicator === 'MINOR_WEAR' ? 84 : physicalIndicator === 'VISIBLE_DAMAGE' ? 58 : 34;
    const agePenalty = Math.min(20, ageYears * 3);
    const usagePenalty = usageFrequency === 'LIGHT' ? 0 : usageFrequency === 'MODERATE' ? 4 : usageFrequency === 'HEAVY' ? 10 : 14;
    const defectPenalty = reportedDefects ? Math.min(22, 10 + Math.floor(reportedDefects.length / 40) * 3) : 0;
    const overduePenalty = Math.min(18, overdueMaintenance * 6);
    const unverifiedRepairPenalty = Math.min(10, Math.max(0, repairCount - verifiedRepairCount) * 3);
    const careBonus = Math.min(10, maintenanceCompleted * 3 + verifiedRepairCount * 2);

    const score = Math.max(0, Math.min(100, Math.round(physicalBase - agePenalty - usagePenalty - defectPenalty - overduePenalty - unverifiedRepairPenalty + careBonus)));
    const categoryLabel = getConditionBand(score);
    const missingInfo = [];
    if (safePhotos.length === 0) missingInfo.push('No object photographs were evaluated (visual inspection omitted).');
    if (warrantyStatus === 'UNKNOWN' || warrantyStatus === 'NONE') missingInfo.push('No warranty record registered.');
    if (maintenanceCompleted === 0) missingInfo.push('No completed maintenance logs recorded.');
    if (repairCount === 0) missingInfo.push('No repair records on file (assumed unverified).');

    const recommendations = [];
    if (overdueMaintenance > 0) recommendations.push('Complete overdue scheduled maintenance tasks immediately to prevent wear escalation.');
    if (physicalIndicator === 'VISIBLE_DAMAGE' || physicalIndicator === 'SEVERE_WEAR' || reportedDefects) {
      recommendations.push('Book an inspection with an authorized repair partner and request an EAS-attested service record.');
    }
    if (warrantyStatus === 'ACTIVE' || warrantyStatus === 'EXPIRING_SOON') {
      recommendations.push('Check warranty coverage eligibility before paying for out-of-pocket repairs.');
    }
    if (score >= 70 && recommendations.length === 0) {
      recommendations.push('Continue recurring maintenance schedule and monitor condition every 3–6 months.');
    }
    if (score < 50) {
      recommendations.push('Consider replacing damaged components or obtaining a professional diagnostic quote before resale.');
    }

    return res.json({
      score,
      category: categoryLabel,
      engine: 'RULE_BASED',
      engineLabel: 'Deterministic Rule-Based Estimate (Not AI Image Analysis)',
      confidence: safePhotos.length > 0 ? 'Low' : 'Medium',
      summary: `Score computed strictly from deterministic ORBIT weighting rules using age (${ageYears}y), usage (${usageFrequency}), condition indicator (${physicalIndicator}), ${maintenanceCompleted} completed maintenance record(s), and ${verifiedRepairCount}/${repairCount} verified repair(s). Uploaded photos were NOT analyzed by an AI vision model in rule-based mode.`,
      observations: [
        `Base physical indicator (${physicalIndicator}): ${physicalBase} pts`,
        `Age & usage adjustment: -${agePenalty + usagePenalty} pts (${ageYears} yr, ${usageFrequency})`,
        reportedDefects ? `Reported defects impact: -${defectPenalty} pts` : 'No defects reported: 0 pts penalty',
        `Maintenance & verified repairs credit: +${careBonus} pts, overdue penalty: -${overduePenalty} pts`,
      ],
      breakdown: {
        physicalAppearance: Math.max(0, Math.min(100, physicalBase - Math.round(defectPenalty / 2))),
        wearAndAge: Math.max(0, Math.min(100, 100 - agePenalty * 2 - usagePenalty * 2)),
        maintenanceCare: Math.max(0, Math.min(100, 65 + careBonus * 3 - overduePenalty * 3)),
        defectImpact: Math.max(0, Math.min(100, 100 - defectPenalty * 3 - unverifiedRepairPenalty * 2)),
      },
      recommendations,
      missingInfo,
      disclaimer: 'This is a transparent rule-based estimate derived from user-supplied fields, NOT an AI vision diagnosis or certified physical inspection.',
      assessedAt: new Date().toISOString(),
    });
  }

  // Real Gemini Interactions API Vision + Multimodal Analysis
  if (!geminiClient) {
    return res.status(503).json({
      error: 'Gemini AI analysis is unavailable because GEMINI_API_KEY is not configured on the server. Switch to the transparent Rule-Based Estimate mode or configure GEMINI_API_KEY in Settings -> Secrets.',
    });
  }

  try {
    const promptText = `Evaluate this physical object's condition and return a strict JSON assessment (score 0-100).
Interpretation bands: 85-100 Excellent, 70-84 Good, 50-69 Moderate, 30-49 Needs Attention, 0-29 Critical.
Be honest about limitations: if no images are supplied, explicitly state that visual appearance could not be directly inspected. Do not fabricate hidden defects.

Object: ${brand} ${model} (${objName}), Category: ${category}, Manufacture Year: ${manufactureYear} (approx age: ${ageYears} yrs)
Self-reported usage frequency: ${usageFrequency}
Self-reported physical condition: ${physicalIndicator}
Reported defects: ${reportedDefects || 'None reported'}
Verified repairs: ${verifiedRepairCount} of ${repairCount} total repairs
Completed maintenance records: ${maintenanceCompleted}
Overdue maintenance tasks: ${overdueMaintenance}
Warranty status: ${warrantyStatus}
Photos attached: ${safePhotos.length}

Provide calibrated scoring, concrete observations based ONLY on supplied images/data, actionable recommendations, missingInfo items, and honest confidence ("Low" | "Medium" | "High").`;

    const inputBlocks = [
      ...safePhotos.map(p => ({ type: 'image', mime_type: p.mimeType, data: p.data })),
      { type: 'text', text: promptText },
    ];

    const interaction = await geminiClient.interactions.create({
      model: 'gemini-helium',
      input: inputBlocks,
      system_instruction: 'You are an objective physical hardware condition inspector for ORBIT. Ground every observation in the provided photos and lifecycle records. Never invent damage or claim certainty where evidence is missing.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            score: { type: 'integer', description: 'Overall health score 0-100' },
            confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            summary: { type: 'string' },
            observations: { type: 'array', items: { type: 'string' } },
            breakdown: {
              type: 'object',
              properties: {
                physicalAppearance: { type: 'integer' },
                wearAndAge: { type: 'integer' },
                maintenanceCare: { type: 'integer' },
                defectImpact: { type: 'integer' },
              },
              required: ['physicalAppearance', 'wearAndAge', 'maintenanceCare', 'defectImpact'],
            },
            recommendations: { type: 'array', items: { type: 'string' } },
            missingInfo: { type: 'array', items: { type: 'string' } },
          },
          required: ['score', 'confidence', 'summary', 'observations', 'breakdown', 'recommendations', 'missingInfo'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response.');
    }
    const parsed = JSON.parse(rawText);
    const clampedScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));

    return res.json({
      score: clampedScore,
      category: getConditionBand(clampedScore),
      engine: safePhotos.length > 0 ? 'GEMINI_VISION' : 'GEMINI_TEXT',
      engineLabel: safePhotos.length > 0 ? 'AI Vision Analysis (Gemini)' : 'AI Lifecycle Analysis (Gemini — No Photos)',
      confidence: ['Low', 'Medium', 'High'].includes(parsed.confidence) ? parsed.confidence : 'Medium',
      summary: String(parsed.summary || '').slice(0, 1000),
      observations: Array.isArray(parsed.observations) ? parsed.observations.slice(0, 8).map(s => String(s).slice(0, 300)) : [],
      breakdown: {
        physicalAppearance: Math.max(0, Math.min(100, Math.round(Number(parsed.breakdown?.physicalAppearance) || clampedScore))),
        wearAndAge: Math.max(0, Math.min(100, Math.round(Number(parsed.breakdown?.wearAndAge) || clampedScore))),
        maintenanceCare: Math.max(0, Math.min(100, Math.round(Number(parsed.breakdown?.maintenanceCare) || clampedScore))),
        defectImpact: Math.max(0, Math.min(100, Math.round(Number(parsed.breakdown?.defectImpact) || clampedScore))),
      },
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations.slice(0, 6).map(s => String(s).slice(0, 300)) : [],
      missingInfo: Array.isArray(parsed.missingInfo) ? parsed.missingInfo.slice(0, 6).map(s => String(s).slice(0, 300)) : [],
      disclaimer: 'AI visual and lifecycle assessments are informational estimates only and do not replace certified professional physical inspections.',
      assessedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[ORBIT Gemini Health Score]', error);
    const status = error?.status === 429 ? 429 : error?.status === 403 ? 403 : 502;
    return res.status(status).json({
      error: error?.message || 'AI condition analysis failed. Please retry or use Rule-Based Estimate mode.',
    });
  }
});

// =============================================================================
// MetaMask Signature-Based Wallet Authentication (One-Time Nonce + Bearer Token)
// =============================================================================
const WALLET_NONCE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const WALLET_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const WALLET_SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const walletNonces = new Map(); // nonce -> { address, chainId, message, expiresAt }
const walletSessions = new Map(); // tokenHash -> { address, chainId, authenticatedAt, expiresAt }
const walletAuthBuckets = new Map(); // ip -> { start, count }

function pruneWalletAuthStores() {
  const now = Date.now();
  for (const [k, v] of walletNonces.entries()) {
    if (v.expiresAt <= now) walletNonces.delete(k);
  }
  for (const [k, v] of walletSessions.entries()) {
    if (v.expiresAt <= now) walletSessions.delete(k);
  }
}

function hashSessionToken(token) {
  return crypto.createHmac('sha256', WALLET_SESSION_SECRET).update(token).digest('hex');
}

app.use('/api/auth/wallet/', (req, res, next) => {
  pruneWalletAuthStores();
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const bucket = walletAuthBuckets.get(key) || { start: now, count: 0 };
  if (now - bucket.start > 60_000) {
    bucket.start = now;
    bucket.count = 0;
  }
  bucket.count += 1;
  walletAuthBuckets.set(key, bucket);
  if (bucket.count > 30) {
    return res.status(429).json({ error: 'Too many wallet authentication requests. Wait a minute and try again.' });
  }
  next();
});

app.post('/api/auth/wallet/nonce', (req, res) => {
  const rawAddress = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
  if (!isValidEthAddress(rawAddress)) {
    return res.status(400).json({ error: 'A valid Ethereum wallet address is required.' });
  }
  const address = ethers.getAddress(rawAddress);
  const rawChainId = Number(req.body?.chainId);
  const chainId = Number.isInteger(rawChainId) && rawChainId > 0 ? rawChainId : 11155111;

  const nonce = crypto.randomBytes(16).toString('hex');
  const issuedAt = new Date();
  const expiresAtDate = new Date(issuedAt.getTime() + WALLET_NONCE_TTL_MS);
  const host = cleanText(String(req.headers['x-forwarded-host'] || req.headers.host || 'ORBIT'), 120);

  const message = [
    `${host} wants you to sign in with your Ethereum account:`,
    address,
    '',
    'Sign this message to prove ownership of your wallet for ORBIT. No gas fee or blockchain transaction is sent.',
    '',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt.toISOString()}`,
    `Expiration Time: ${expiresAtDate.toISOString()}`,
  ].join('\n');

  walletNonces.set(nonce, {
    address: address.toLowerCase(),
    checksumAddress: address,
    chainId,
    message,
    expiresAt: expiresAtDate.getTime(),
  });

  return res.json({
    nonce,
    message,
    chainId,
    expiresAt: expiresAtDate.toISOString(),
  });
});

app.post('/api/auth/wallet/verify', (req, res) => {
  const rawAddress = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
  const nonce = typeof req.body?.nonce === 'string' ? req.body.nonce.trim() : '';
  const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';

  if (!isValidEthAddress(rawAddress)) {
    return res.status(400).json({ error: 'Valid Ethereum address is required.' });
  }
  if (!/^[a-fA-F0-9]{32}$/.test(nonce)) {
    return res.status(400).json({ error: 'Invalid authentication nonce.' });
  }
  if (!/^0x[a-fA-F0-9]{130}$/.test(signature)) {
    return res.status(400).json({ error: 'A valid 65-byte MetaMask signature is required.' });
  }

  const record = walletNonces.get(nonce);
  // Immediately consume nonce to guarantee one-time use and prevent replay attacks
  walletNonces.delete(nonce);

  if (!record || record.expiresAt <= Date.now()) {
    return res.status(401).json({ error: 'Authentication nonce is invalid, expired, or already used. Please request a new sign-in prompt.' });
  }

  const expectedLower = rawAddress.toLowerCase();
  if (record.address !== expectedLower) {
    return res.status(403).json({ error: 'Nonce was not issued for this wallet address.' });
  }

  try {
    const recovered = ethers.verifyMessage(record.message, signature);
    if (recovered.toLowerCase() !== expectedLower) {
      return res.status(403).json({
        error: `Signature mismatch: signed by ${recovered.slice(0, 6)}…${recovered.slice(-4)}, expected ${rawAddress.slice(0, 6)}…${rawAddress.slice(-4)}.`,
      });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(token);
    const now = new Date();
    const expiresAtDate = new Date(now.getTime() + WALLET_SESSION_TTL_MS);

    walletSessions.set(tokenHash, {
      address: ethers.getAddress(recovered),
      chainId: record.chainId,
      authenticatedAt: now.toISOString(),
      expiresAt: expiresAtDate.getTime(),
    });

    return res.json({
      authenticated: true,
      token,
      address: ethers.getAddress(recovered),
      chainId: record.chainId,
      authenticatedAt: now.toISOString(),
      expiresAt: expiresAtDate.toISOString(),
    });
  } catch (err) {
    return res.status(400).json({ error: `Signature verification failed: ${err?.message || 'invalid signature'}` });
  }
});

app.get('/api/auth/wallet/session', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ authenticated: false, error: 'No wallet session token provided.' });
  }
  const session = walletSessions.get(hashSessionToken(token));
  if (!session || session.expiresAt <= Date.now()) {
    return res.status(401).json({ authenticated: false, error: 'Wallet session expired or invalid.' });
  }
  return res.json({
    authenticated: true,
    address: session.address,
    chainId: session.chainId,
    authenticatedAt: session.authenticatedAt,
    expiresAt: new Date(session.expiresAt).toISOString(),
  });
});

app.post('/api/auth/wallet/logout', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) {
    walletSessions.delete(hashSessionToken(token));
  }
  return res.json({ ok: true });
});

// Vercel runs this Express application as a serverless function through api/[...path].js.
// Keep the local development/static-server behaviour unchanged outside Vercel.
if (!process.env.VERCEL) {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => console.log(`ORBIT app + TinyFish API listening on http://localhost:${PORT}`));
}

// Export the same configured app for Vercel's Node.js function runtime.
export default app;
