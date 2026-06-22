// FNV-1a 32-bit hash algorithm (Client-side implementation matching the backend)
function fnv1a(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return hash >>> 0;
}

// System configuration
const CACHE_NODES = ['CacheNode-A', 'CacheNode-B', 'CacheNode-C'];
const VNODES_PER_NODE = 20;

// State management
let currentRankingMode = 'popular'; // 'popular' or 'recent'
let debounceTimer = null;
let suggestionsList = [];
let selectedSuggestionIndex = -1;
let clientPendingQueue = []; // Local queue to display search submissions instantly

// DOM elements
const searchInput = document.getElementById('search-input');
const btnSearchSubmit = document.getElementById('btn-search-submit');
const suggestionsDropdown = document.getElementById('suggestions-dropdown');
const searchResponseCard = document.getElementById('search-response-card');
const searchResponseBody = document.getElementById('search-response-body');
const trendingList = document.getElementById('trending-list');

const btnModePopular = document.getElementById('btn-mode-popular');
const btnModeRecent = document.getElementById('btn-mode-recent');

// Canvas Setup
const canvas = document.getElementById('hash-ring-canvas');
const ctx = canvas.getContext('2d');
const cx = canvas.width / 2;
const cy = canvas.height / 2;
const ringRadius = 110;

// Precompute Virtual Nodes on client-side ring
const ringVnodes = [];
for (const node of CACHE_NODES) {
  for (let i = 0; i < VNODES_PER_NODE; i++) {
    const vnodeName = `${node}#${i}`;
    const hash = fnv1a(vnodeName);
    const angle = (hash / 0xffffffff) * 2 * Math.PI - Math.PI / 2; // offset -90 deg so 0 is at top
    ringVnodes.push({ hash, node, angle });
  }
}
ringVnodes.sort((a, b) => a.hash - b.hash);

// Initialize application
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  drawRing(null, null); // Initial draw
  pollStats();
  setInterval(pollStats, 1000); // Poll metrics every 1s
});

function setupEventListeners() {
  // Input typing with debouncing
  searchInput.addEventListener('input', () => {
    selectedSuggestionIndex = -1;
    clearTimeout(debounceTimer);
    
    const query = searchInput.value;
    if (!query.trim()) {
      closeDropdown();
      drawRing(null, null);
      return;
    }
    
    // Animate hash ring pointer dynamically while typing
    const hash = fnv1a(query.toLowerCase());
    const routedNode = routeKeyToNode(hash);
    drawRing(hash, routedNode);
    
    debounceTimer = setTimeout(() => {
      fetchSuggestions(query);
    }, 180); // 180ms debounce
  });

  // Keyboard navigation on suggestions dropdown
  searchInput.addEventListener('keydown', (e) => {
    if (suggestionsDropdown.classList.contains('hidden')) return;

    const items = suggestionsDropdown.querySelectorAll('.suggestion-item');
    if (items.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedSuggestionIndex = (selectedSuggestionIndex + 1) % items.length;
      updateSuggestionSelection(items);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedSuggestionIndex = (selectedSuggestionIndex - 1 + items.length) % items.length;
      updateSuggestionSelection(items);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedSuggestionIndex >= 0 && selectedSuggestionIndex < items.length) {
        // Submit the selected suggestion
        const selectedWord = items[selectedSuggestionIndex].getAttribute('data-word');
        searchInput.value = selectedWord;
        submitSearch(selectedWord);
      } else {
        // Submit whatever is written
        submitSearch(searchInput.value);
      }
    } else if (e.key === 'Escape') {
      closeDropdown();
    }
  });

  // Submit button
  btnSearchSubmit.addEventListener('click', () => {
    submitSearch(searchInput.value);
  });

  // Toggle modes
  btnModePopular.addEventListener('click', () => {
    currentRankingMode = 'popular';
    btnModePopular.classList.add('active');
    btnModeRecent.classList.remove('active');
    if (searchInput.value.trim()) {
      fetchSuggestions(searchInput.value);
    }
  });

  btnModeRecent.addEventListener('click', () => {
    currentRankingMode = 'recent';
    btnModeRecent.classList.add('active');
    btnModePopular.classList.remove('active');
    if (searchInput.value.trim()) {
      fetchSuggestions(searchInput.value);
    }
  });

  // Close dropdown on click outside
  document.addEventListener('click', (e) => {
    if (!searchInput.contains(e.target) && !suggestionsDropdown.contains(e.target)) {
      closeDropdown();
    }
  });

  // Actions buttons
  document.getElementById('btn-flush-now').addEventListener('click', forceFlush);
  document.getElementById('btn-clear-cache').addEventListener('click', clearCache);
}

// Fetch suggestions from Express API
async function fetchSuggestions(query) {
  try {
    const response = await fetch(`/suggest?q=${encodeURIComponent(query)}&mode=${currentRankingMode}`);
    const data = await response.json();
    suggestionsList = data.suggestions || [];
    renderSuggestions(query);

    // Update Consistent Hash visual indicators from server response
    const hash = fnv1a(query.toLowerCase());
    const routedNode = routeKeyToNode(hash);
    drawRing(hash, routedNode);
    updateRoutingStats(query, hash, routedNode);
  } catch (err) {
    console.error('Error fetching suggestions:', err);
  }
}

// Determine routed node from hash (Consistent Hashing client simulation)
function routeKeyToNode(hash) {
  if (ringVnodes.length === 0) return null;
  let index = 0;
  for (let i = 0; i < ringVnodes.length; i++) {
    if (ringVnodes[i].hash >= hash) {
      index = i;
      break;
    }
  }
  return ringVnodes[index].node;
}

// Highlight matching character strings in autocomplete dropdown
function highlightText(text, prefix) {
  if (!prefix) return text;
  const cleanText = text.toLowerCase();
  const cleanPrefix = prefix.toLowerCase();
  
  if (cleanText.startsWith(cleanPrefix)) {
    const matchingPart = text.substring(0, prefix.length);
    const nonMatchingPart = text.substring(prefix.length);
    return `<strong>${escapeHtml(matchingPart)}</strong>${escapeHtml(nonMatchingPart)}`;
  }
  return escapeHtml(text);
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Render the suggestions dropdown
function renderSuggestions(prefix) {
  if (suggestionsList.length === 0) {
    suggestionsDropdown.innerHTML = `<div class="suggestion-item"><span class="suggestion-text" style="color: var(--text-muted)">No suggestions found</span></div>`;
    suggestionsDropdown.classList.remove('hidden');
    return;
  }

  suggestionsDropdown.innerHTML = suggestionsList.map((item, index) => {
    const scoreVal = currentRankingMode === 'recent' ? item.recentScore : item.count;
    const scoreLabel = currentRankingMode === 'recent' ? 'score' : 'searches';
    return `
      <div class="suggestion-item" data-word="${escapeHtml(item.word)}" data-index="${index}">
        <span class="suggestion-text">${highlightText(item.word, prefix)}</span>
        <span class="suggestion-meta">${scoreVal.toLocaleString()} ${scoreLabel}</span>
      </div>
    `;
  }).join('');

  // Add click events to suggestion items
  suggestionsDropdown.querySelectorAll('.suggestion-item').forEach(item => {
    item.addEventListener('click', () => {
      const word = item.getAttribute('data-word');
      searchInput.value = word;
      submitSearch(word);
    });
  });

  suggestionsDropdown.classList.remove('hidden');
}

function updateSuggestionSelection(items) {
  items.forEach((item, index) => {
    if (index === selectedSuggestionIndex) {
      item.classList.add('selected');
      // Scroll into view if needed
      item.scrollIntoView({ block: 'nearest' });
    } else {
      item.classList.remove('selected');
    }
  });
}

function closeDropdown() {
  suggestionsDropdown.classList.add('hidden');
  selectedSuggestionIndex = -1;
}

// Submit search query to POST /search (buffers write)
async function submitSearch(query) {
  if (!query || !query.trim()) return;
  const cleanQuery = query.trim();

  // Add to local visual queue instantly
  clientPendingQueue.push(cleanQuery);
  renderClientPendingQueue();

  closeDropdown();
  searchInput.value = ''; // clear input

  try {
    const response = await fetch('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: cleanQuery })
    });
    const data = await response.json();

    // Show response card
    searchResponseCard.classList.remove('hidden');
    searchResponseBody.innerHTML = `Dummy Search Response: <code>${JSON.stringify(data)}</code>`;
    
    // Hide response card after 3 seconds
    setTimeout(() => {
      searchResponseCard.classList.add('hidden');
    }, 3000);

    // Refresh metrics immediately
    pollStats();
  } catch (err) {
    console.error('Error submitting search:', err);
  }
}

// Visual representation of the client pending write queue
function renderClientPendingQueue() {
  const container = document.getElementById('queue-tags');
  if (clientPendingQueue.length === 0) {
    container.innerHTML = `<span class="empty-queue-msg">Queue empty. Submit searches to buffer.</span>`;
    return;
  }
  container.innerHTML = clientPendingQueue.map(q => `<span class="queue-tag">${escapeHtml(q)}</span>`).join('');
}

// Draw the Consistent Hash Ring
function drawRing(activeHash, routedNode) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 1. Draw outer circle ring track
  ctx.beginPath();
  ctx.arc(cx, cy, ringRadius, 0, 2 * Math.PI);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 10;
  ctx.stroke();

  // 2. Draw all virtual nodes as small color-coded dots
  for (const vn of ringVnodes) {
    const px = cx + ringRadius * Math.cos(vn.angle);
    const py = cy + ringRadius * Math.sin(vn.angle);

    ctx.beginPath();
    ctx.arc(px, py, 4, 0, 2 * Math.PI);
    
    // Color code nodes
    if (vn.node === 'CacheNode-A') {
      ctx.fillStyle = '#0072ff'; // Blue
    } else if (vn.node === 'CacheNode-B') {
      ctx.fillStyle = '#9b51e0'; // Purple
    } else {
      ctx.fillStyle = '#00e676'; // Green
    }
    
    ctx.fill();
    
    // Draw subtle border around vnodes
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 3. Draw active pointer line if a prefix is typed
  if (activeHash !== null) {
    const activeAngle = (activeHash / 0xffffffff) * 2 * Math.PI - Math.PI / 2;
    const px = cx + ringRadius * Math.cos(activeAngle);
    const py = cy + ringRadius * Math.sin(activeAngle);

    // Glowing sector shadow
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, ringRadius + 6, activeAngle - 0.04, activeAngle + 0.04);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 242, 254, 0.15)';
    ctx.fill();

    // Line from center
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.strokeStyle = 'var(--color-cyan)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Pulse dot on intersection
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(0, 242, 254, 0.4)';
    ctx.fill();
    
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, 2 * Math.PI);
    ctx.fillStyle = 'var(--color-cyan)';
    ctx.fill();

    // Highlight the target node's vnodes
    for (const vn of ringVnodes) {
      if (vn.node === routedNode) {
        const vpx = cx + ringRadius * Math.cos(vn.angle);
        const vpy = cy + ringRadius * Math.sin(vn.angle);
        ctx.beginPath();
        ctx.arc(vpx, vpy, 6, 0, 2 * Math.PI);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }
}

function updateRoutingStats(prefix, hash, node) {
  document.getElementById('debug-prefix').innerText = `"${prefix}"`;
  document.getElementById('debug-hash').innerText = `0x${hash.toString(16).toUpperCase()}`;
  document.getElementById('debug-node').innerText = node || '-';

  document.getElementById('active-node-display').innerText = node || '-';
  document.getElementById('active-node-display').style.color = 
    node === 'CacheNode-A' ? '#0072ff' : (node === 'CacheNode-B' ? '#9b51e0' : '#00e676');
  document.getElementById('hash-val-display').innerText = `0x${hash.toString(16).toUpperCase()}`;
}

// Poll backend stats periodically
async function pollStats() {
  try {
    const response = await fetch('/stats');
    const data = await response.json();

    updateMetricsUI(data);
    updateTrendingUI(data.trending);
  } catch (err) {
    console.error('Error polling stats:', err);
  }
}

function updateMetricsUI(data) {
  // Update latency
  document.getElementById('metric-p95').innerText = `${data.latencies.p95.toFixed(2)} ms`;
  document.getElementById('metric-p50').innerText = `p50: ${data.latencies.p50.toFixed(2)} ms | avg: ${data.latencies.avg.toFixed(2)} ms`;

  // Update Cache Hit Rate
  document.getElementById('metric-hit-rate').innerText = `${data.cache.hitRate.toFixed(1)}%`;
  document.getElementById('metric-cache-stats').innerText = `Hits: ${data.cache.totalHits} | Misses: ${data.cache.totalMisses}`;

  // Update DB Ops
  document.getElementById('metric-db-ops').innerText = `R: ${data.database.dbReads} | W: ${data.database.dbWrites}`;

  // Update Write Reduction Rate
  document.getElementById('metric-write-reduction').innerText = `${data.batchWriter.writeReductionRate.toFixed(1)}%`;
  document.getElementById('metric-write-stats').innerText = `Buffer: ${data.batchWriter.pendingBufferCount} / 50 | Saved: ${data.batchWriter.totalRawWrites - data.batchWriter.totalDbWrites}`;

  // Update progress bar
  const ratioText = `${data.batchWriter.pendingBufferCount} / 50`;
  document.getElementById('buffer-ratio').innerText = ratioText;
  
  const fillPercent = Math.min(100, (data.batchWriter.pendingBufferCount / 50) * 100);
  document.getElementById('buffer-fill-bar').style.width = `${fillPercent}%`;
  
  // If buffer count is 0, we can clear the client-side pending queue
  if (data.batchWriter.pendingBufferCount === 0) {
    clientPendingQueue = [];
    renderClientPendingQueue();
  } else {
    // If local buffer is empty but server reports pending, keep it (or sync size)
    if (clientPendingQueue.length === 0 && data.batchWriter.pendingBufferCount > 0) {
      clientPendingQueue = Array(data.batchWriter.pendingBufferCount).fill('...');
      renderClientPendingQueue();
    }
  }

  // Update Cache Node Allocations list
  const barContainer = document.getElementById('cache-nodes-bar-container');
  let barsHtml = '';
  
  const totalKeysInCaches = data.cache.nodeStats.reduce((sum, node) => sum + node.keysCount, 0);

  data.cache.nodeStats.forEach(node => {
    const pct = totalKeysInCaches > 0 ? (node.keysCount / totalKeysInCaches) * 100 : 0;
    barsHtml += `
      <div class="node-bar-row">
        <div class="node-bar-meta">
          <span class="node-bar-name">${node.name}</span>
          <span class="node-bar-keys">${node.keysCount} keys (${node.hits} hits, ${node.misses} misses)</span>
        </div>
        <div class="node-bar-track">
          <div class="node-bar-fill" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  });
  barContainer.innerHTML = barsHtml;
}

function updateTrendingUI(trending) {
  const container = document.getElementById('trending-list');
  const items = currentRankingMode === 'recent' ? trending.recent : trending.popular;
  
  if (!items || items.length === 0) {
    container.innerHTML = `<span class="empty-queue-msg">No queries in database yet.</span>`;
    return;
  }

  container.innerHTML = items.slice(0, 12).map(item => {
    const scoreVal = currentRankingMode === 'recent' ? item.recentScore : item.count;
    const scoreLabel = currentRankingMode === 'recent' ? 'score' : 'searches';
    return `
      <span class="trend-tag" onclick="clickTrendTag('${escapeHtml(item.word)}')">
        ${escapeHtml(item.word)} <small style="opacity:0.65; margin-left:3px;">(${scoreVal})</small>
      </span>
    `;
  }).join('');
}

// Global handle for tag clicks (attached to window scope)
window.clickTrendTag = function(word) {
  searchInput.value = word;
  submitSearch(word);
};

// Force trigger batch writer flush
async function forceFlush() {
  try {
    const response = await fetch('/flush', { method: 'POST' });
    const data = await response.json();
    console.log(data.message);
    clientPendingQueue = [];
    renderClientPendingQueue();
    pollStats();
  } catch (err) {
    console.error('Error flushing buffer:', err);
  }
}

// Clear cache nodes
async function clearCache() {
  try {
    const response = await fetch('/cache/clear', { method: 'POST' });
    const data = await response.json();
    console.log(data.message);
    pollStats();
  } catch (err) {
    console.error('Error clearing cache:', err);
  }
}
