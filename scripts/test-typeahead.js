import { Trie } from '../src/trie.js';
import { ConsistentHashRing, fnv1a } from '../src/consistent-hash.js';
import { CacheManager } from '../src/cache-manager.js';
import { BatchWriter } from '../src/batch-writer.js';

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(` ✅ PASS: ${message}`);
    testsPassed++;
  } else {
    console.error(` ❌ FAIL: ${message}`);
    testsFailed++;
  }
}

console.log('==================================================');
console.log('      Running Programmatic System Test Suit       ');
console.log('==================================================');

// --- TEST 1: TRIE DATABASE & PREFIX SEARCH ---
function testTrie() {
  console.log('\n--- Test 1: Custom Trie & Autocomplete Sorting ---');
  const trie = new Trie();
  trie.insert('iphone', 100);
  trie.insert('iphone case', 50);
  trie.insert('iphone charger', 200);
  trie.insert('ipad', 300);
  trie.insert('macbook', 400);

  trie.buildCachedSuggestions();

  // Test overall suggestions sorted by count desc
  const suggestIphone = trie.getSuggestions('iph', 'popular');
  assert(suggestIphone.length === 3, 'Should find exactly 3 suggestions for prefix "iph"');
  assert(suggestIphone[0].word === 'iphone charger', 'First suggestion should be "iphone charger" (count 200)');
  assert(suggestIphone[1].word === 'iphone', 'Second suggestion should be "iphone" (count 100)');
  assert(suggestIphone[2].word === 'iphone case', 'Third suggestion should be "iphone case" (count 50)');

  const suggestIpad = trie.getSuggestions('ipa', 'popular');
  assert(suggestIpad[0].word === 'ipad', 'Should match "ipad" (count 300)');

  const suggestEmpty = trie.getSuggestions('xyz', 'popular');
  assert(suggestEmpty.length === 0, 'Should return empty array for non-existent prefix');
}

// --- TEST 2: CONSISTENT HASHING RING ---
function testConsistentHashing() {
  console.log('\n--- Test 2: Consistent Hashing Ring ---');
  const ring = new ConsistentHashRing(['Node-A', 'Node-B', 'Node-C'], 10);
  
  const hash1 = fnv1a('iphone');
  const node1 = ring.getNode('iphone');
  const node2 = ring.getNode('iphone');
  assert(node1 === node2, 'Routing should be deterministic (same prefix routes to same node)');

  const nodeA_vnodes = ring.ring.filter(x => x.node === 'Node-A').length;
  assert(nodeA_vnodes === 10, 'Node-A should have exactly 10 virtual nodes on the ring');

  // Verify node changes when adding/removing nodes
  const nodeBefore = ring.getNode('macbook');
  ring.removeNode(nodeBefore);
  const nodeAfter = ring.getNode('macbook');
  assert(nodeBefore !== nodeAfter, 'Removing a node should re-route its mapped keys to other nodes');
}

// --- TEST 3: CACHE MECHANICS & TTL ---
async function testCache() {
  console.log('\n--- Test 3: Distributed Cache & TTL Expiry ---');
  const cacheManager = new CacheManager(['Node-A', 'Node-B'], 10, 100); // 100ms TTL

  cacheManager.set('iph', 'popular', [{ word: 'iphone', count: 100 }]);
  
  let cached = cacheManager.get('iph', 'popular');
  assert(cached !== null, 'Cache hit: Should retrieve suggestions before expiry');
  assert(cached[0].word === 'iphone', 'Cached suggestion value should match');

  // Wait 150ms for TTL to expire
  await new Promise(resolve => setTimeout(resolve, 150));

  cached = cacheManager.get('iph', 'popular');
  assert(cached === null, 'Cache miss: Cache entry should expire after TTL threshold');
}

// --- TEST 4: BATCH WRITER & WRITE REDUCTION ---
function testBatchWrites() {
  console.log('\n--- Test 4: Batch Writes & Write Reduction Rate ---');
  let flushCount = 0;
  let flushedData = null;

  const batchWriter = new BatchWriter((aggregated, raw) => {
    flushCount++;
    flushedData = { aggregated, raw };
  }, { flushIntervalMs: 1000, maxBufferSize: 10 });

  // Simulate 10 searches for 3 unique queries
  batchWriter.add('iphone');
  batchWriter.add('iphone');
  batchWriter.add('shoes');
  batchWriter.add('iphone');
  batchWriter.add('shoes');
  batchWriter.add('laptop');
  batchWriter.add('iphone');
  batchWriter.add('shoes');
  batchWriter.add('iphone');
  batchWriter.add('iphone'); // 10th item forces flush

  assert(flushCount === 1, 'Batch writer should flush immediately upon hitting max buffer size (10)');
  assert(flushedData.aggregated['iphone'] === 6, 'Should aggregate 6 searches for "iphone"');
  assert(flushedData.aggregated['shoes'] === 3, 'Should aggregate 3 searches for "shoes"');
  assert(flushedData.aggregated['laptop'] === 1, 'Should aggregate 1 search for "laptop"');

  const stats = batchWriter.getStats();
  assert(stats.totalRawWrites === 10, 'Total raw write requests should be 10');
  assert(stats.totalDbWrites === 3, 'Total database writes should be 3 (one per unique query)');
  assert(stats.writeReductionRate === 70.00, `Write reduction should be 70% (actual: ${stats.writeReductionRate}%)`);
}

// --- TEST 5: RECENCY-AWARE RANKING ---
function testRecency() {
  console.log('\n--- Test 5: Recency-Aware (Trending) Ranking ---');
  const trie = new Trie();
  
  // "iphone" has huge historical count, "banana" has tiny count
  trie.insert('iphone', 500);
  trie.insert('banana', 5);
  trie.buildCachedSuggestions();

  const history = [
    { query: 'banana', timestamp: Date.now() },
    { query: 'banana', timestamp: Date.now() - 1000 },
    { query: 'banana', timestamp: Date.now() - 2000 }
  ];

  // Refresh recent scores
  trie.refreshRecencyScores(history);

  // Under Overall Popularity, "iphone" is #1
  const suggestionsPopular = trie.getSuggestions('', 'popular');
  assert(suggestionsPopular[0].word === 'iphone', 'Popular mode: "iphone" should rank #1 due to high count');

  // Under Recency-Aware, "banana" shoots to #1 due to recent burst
  const suggestionsRecent = trie.getSuggestions('', 'recent');
  assert(suggestionsRecent[0].word === 'banana', 'Recent mode: "banana" should rank #1 due to recent activity spikes');
}

// --- TEST 6: LATENCY & PERFORMANCE BENCHMARK ---
function runPerformanceBenchmark() {
  console.log('\n--- Test 6: Performance Benchmark (Latency & Load) ---');
  const trie = new Trie();
  
  // Seed with 10,000 simple queries for latency sizing
  for (let i = 0; i < 10000; i++) {
    trie.insert(`query-${i}`, Math.floor(Math.random() * 1000));
  }
  trie.buildCachedSuggestions();

  const latencies = [];
  const queryPool = ['que', 'query-', 'query-1', 'query-5', 'nonexistent'];

  // Simulate 1000 reads
  for (let i = 0; i < 1000; i++) {
    const q = queryPool[i % queryPool.length];
    
    const start = process.hrtime();
    trie.getSuggestions(q, 'popular');
    const diff = process.hrtime(start);
    
    const latencyMs = (diff[0] * 1000) + (diff[1] / 1000000);
    latencies.push(latencyMs);
  }

  // Calculate metrics
  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((sum, v) => sum + v, 0) / latencies.length;
  const p50 = latencies[Math.floor(latencies.length * 0.5)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];

  console.log(` ⚡ [Benchmark] Successfully simulated 1,000 typeahead lookups:`);
  console.log(`    - Average Read Latency: ${avg.toFixed(4)} ms`);
  console.log(`    - p50 Read Latency:     ${p50.toFixed(4)} ms`);
  console.log(`    - p95 Read Latency:     ${p95.toFixed(4)} ms`);

  assert(p95 < 1.0, 'Performance target check: p95 read latency should be under 1ms (Trie lookup efficiency)');
}

async function runAll() {
  testTrie();
  testConsistentHashing();
  await testCache();
  testBatchWrites();
  testRecency();
  runPerformanceBenchmark();

  console.log('\n==================================================');
  console.log(`Test Execution Finished! Passed: ${testsPassed}, Failed: ${testsFailed}`);
  console.log('==================================================');

  if (testsFailed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runAll();
