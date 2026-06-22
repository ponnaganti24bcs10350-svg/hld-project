import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { Database } from './src/db.js';
import { CacheManager } from './src/cache-manager.js';
import { BatchWriter } from './src/batch-writer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 1. Initialize DB and Trie
const db = new Database();
const trie = db.load();

// 2. Initialize Cache Manager (3 logical cache nodes, 20 vnodes each)
const cacheManager = new CacheManager(['CacheNode-A', 'CacheNode-B', 'CacheNode-C'], 20, 30000); // 30s TTL

// Latency tracking queue (capped at last 1000 reads to measure p50, p95, avg)
const latencyHistory = [];
let totalRequests = 0;

function trackLatency(ms) {
  latencyHistory.push(ms);
  if (latencyHistory.length > 1000) {
    latencyHistory.shift(); // Evict oldest
  }
}

function getLatencyPercentiles() {
  if (latencyHistory.length === 0) {
    return { p50: 0, p95: 0, avg: 0 };
  }
  const sorted = [...latencyHistory].sort((a, b) => a - b);
  const avg = sorted.reduce((sum, val) => sum + val, 0) / sorted.length;
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || sorted[sorted.length - 1];
  
  return {
    p50: parseFloat(p50.toFixed(3)),
    p95: parseFloat(p95.toFixed(3)),
    avg: parseFloat(avg.toFixed(3))
  };
}

// 3. Initialize Batch Writer
// Aggregates client searches in memory and flushes them to the Trie & persists snapshot.
const batchWriter = new BatchWriter((aggregatedCounts, newEvents) => {
  console.log(`[BatchWriter] Flushing ${newEvents.length} searches to database...`);
  
  // 1. Append new search events to recent history
  db.recentHistory.push(...newEvents);
  
  // Prune history older than the recency window (e.g. 2 minutes)
  const now = Date.now();
  db.recentHistory = db.recentHistory.filter(
    item => (now - item.timestamp) < trie.recentWindowMs
  );

  // 2. Apply counts to Trie and proactively invalidate affected caches
  for (const word in aggregatedCounts) {
    const countDelta = aggregatedCounts[word];
    db.incrementWrites(); // Increment DB write operations

    trie.updateWord(word, countDelta, db.recentHistory);

    // Cache Invalidation: clear cached entries for matching prefixes of the updated query
    // e.g. updating "iphone" invalidates "i", "ip", "iph", "ipho", "iphon", "iphone" caches.
    for (let len = 1; len <= word.length; len++) {
      const prefix = word.substring(0, len);
      cacheManager.invalidate(prefix, 'popular');
      cacheManager.invalidate(prefix, 'recent');
    }
  }

  // 3. Refresh recency ranking scores (decays older trending searches)
  trie.refreshRecencyScores(db.recentHistory);

  // 4. Save DB snapshot to disk
  db.save(trie);
  
  console.log('[BatchWriter] Flush complete, DB snapshot updated.');
}, {
  flushIntervalMs: 5000, // Flush every 5 seconds
  maxBufferSize: 50      // Or after 50 queries
});

// Start periodic flusher
batchWriter.start();

/**
 * GET /suggest?q=<prefix>&mode=<popular|recent>
 * Fetch typeahead suggestions.
 */
app.get('/suggest', (req, res) => {
  const start = process.hrtime();
  totalRequests++;

  const prefix = (req.query.q || '').trim().toLowerCase();
  const mode = req.query.mode === 'recent' ? 'recent' : 'popular';

  // Check cache first
  let suggestions = cacheManager.get(prefix, mode);
  let cacheHit = true;

  if (!suggestions) {
    // Cache Miss
    cacheHit = false;
    db.incrementReads(); // Database read increment
    suggestions = trie.getSuggestions(prefix, mode);
    cacheManager.set(prefix, mode, suggestions);
  }

  const diff = process.hrtime(start);
  const latencyMs = (diff[0] * 1000) + (diff[1] / 1000000); // convert to milliseconds
  trackLatency(latencyMs);

  res.json({
    query: prefix,
    mode,
    cacheHit,
    latencyMs: parseFloat(latencyMs.toFixed(3)),
    suggestions: suggestions.map(item => ({
      word: item.word,
      count: item.count,
      recentScore: item.recentScore
    }))
  });
});

/**
 * POST /search
 * Submit a search query.
 */
app.post('/search', (req, res) => {
  const { query } = req.body;
  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Search query must be a non-empty string.' });
  }

  // Add to batch writer buffer
  batchWriter.add(query.trim());

  res.json({ message: 'Searched' });
});

/**
 * GET /cache/debug?prefix=<prefix>
 * Debug consistent hashing routing and node contents for a prefix.
 */
app.get('/cache/debug', (req, res) => {
  const prefix = (req.query.prefix || '').trim().toLowerCase();
  const info = cacheManager.getDebugInfo(prefix);
  res.json(info);
});

/**
 * GET /stats
 * Returns system dashboard stats.
 */
app.get('/stats', (req, res) => {
  const dbStats = db.getStats();
  const cacheStats = cacheManager.getStats();
  const batchStats = batchWriter.getStats();
  const latencies = getLatencyPercentiles();

  res.json({
    totalRequests,
    latencies,
    database: dbStats,
    cache: cacheStats,
    batchWriter: batchStats,
    trending: {
      popular: trie.getSuggestions('', 'popular'),
      recent: trie.getSuggestions('', 'recent')
    }
  });
});

/**
 * POST /cache/clear
 * Clears all cache nodes manually.
 */
app.post('/cache/clear', (req, res) => {
  cacheManager.clearAll();
  res.json({ message: 'All cache nodes cleared.' });
});

/**
 * POST /flush
 * Forces immediate flush of batch writer buffer.
 */
app.post('/flush', (req, res) => {
  batchWriter.flush();
  res.json({ message: 'Batch writer buffer flushed.' });
});

// Handle graceful shutdown to flush buffer and avoid data loss
function gracefulShutdown() {
  console.log('\nGraceful shutdown signal received. Cleaning up...');
  batchWriter.stop();
  batchWriter.flush(); // Flush any remaining searches in buffer
  console.log('Batch writer flushed. Server shutting down.');
  process.exit(0);
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`Search Typeahead Server running at: http://localhost:${PORT}`);
  console.log(`Serving premium search UI dashboard...`);
  console.log(`==================================================`);
});
