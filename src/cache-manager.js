import { ConsistentHashRing } from './consistent-hash.js';

class CacheNode {
  constructor(name) {
    this.name = name;
    this.store = new Map(); // key -> { value, expiresAt }
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key); // TTL Expired
      this.misses++;
      return null;
    }

    this.hits++;
    return entry.value;
  }

  set(key, value, ttlMs) {
    // Basic eviction if cache grows too large
    if (this.store.size >= 500) {
      // Evict first (oldest) key in Map
      const firstKey = this.store.keys().next().value;
      this.store.delete(firstKey);
    }
    
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs
    });
  }

  delete(key) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  getStats() {
    return {
      name: this.name,
      hits: this.hits,
      misses: this.misses,
      keysCount: this.store.size,
      keys: Array.from(this.store.keys())
    };
  }
}

export class CacheManager {
  constructor(nodeNames = ['CacheNode-A', 'CacheNode-B', 'CacheNode-C'], vnodesPerNode = 20, defaultTtlMs = 30000) {
    this.defaultTtlMs = defaultTtlMs;
    this.ring = new ConsistentHashRing(nodeNames, vnodesPerNode);
    this.nodes = {};

    for (const name of nodeNames) {
      this.nodes[name] = new CacheNode(name);
    }
  }

  /**
   * Retrieves suggestions from the routed CacheNode.
   */
  get(prefix, mode) {
    const nodeName = this.ring.getNode(prefix);
    if (!nodeName) return null;

    const cacheKey = `${mode}:${prefix}`;
    return this.nodes[nodeName].get(cacheKey);
  }

  /**
   * Caches suggestions in the routed CacheNode.
   */
  set(prefix, mode, suggestions, ttlMs = this.defaultTtlMs) {
    const nodeName = this.ring.getNode(prefix);
    if (!nodeName) return;

    const cacheKey = `${mode}:${prefix}`;
    this.nodes[nodeName].set(cacheKey, suggestions, ttlMs);
  }

  /**
   * Invalidates a prefix from the cache ring.
   */
  invalidate(prefix, mode) {
    const nodeName = this.ring.getNode(prefix);
    if (!nodeName) return;

    const cacheKey = `${mode}:${prefix}`;
    this.nodes[nodeName].delete(cacheKey);
  }

  /**
   * Clears all cache nodes and resets hit/miss stats.
   */
  clearAll() {
    for (const name in this.nodes) {
      this.nodes[name].clear();
    }
  }

  /**
   * Returns cache metrics and hit/miss rates.
   */
  getStats() {
    let totalHits = 0;
    let totalMisses = 0;
    const nodeStats = [];

    for (const name in this.nodes) {
      const stats = this.nodes[name].getStats();
      totalHits += stats.hits;
      totalMisses += stats.misses;
      nodeStats.push(stats);
    }

    const totalRequests = totalHits + totalMisses;
    const hitRate = totalRequests > 0 ? (totalHits / totalRequests) * 100 : 0;

    return {
      totalHits,
      totalMisses,
      hitRate: parseFloat(hitRate.toFixed(2)),
      nodeStats
    };
  }

  /**
   * Debugs consistent hashing routing and cache contents for a given prefix.
   */
  getDebugInfo(prefix) {
    const nodeName = this.ring.getNode(prefix);
    const popularKey = `popular:${prefix}`;
    const recentKey = `recent:${prefix}`;
    
    const node = this.nodes[nodeName];
    const popularVal = node ? node.store.get(popularKey) : null;
    const recentVal = node ? node.store.get(recentKey) : null;

    const ringInfo = this.ring.getRingDebugInfo();

    return {
      prefix,
      routedNode: nodeName,
      ringHash: ringInfo.ringMap.find(item => item.node === nodeName)?.hash || null,
      cachedPopular: popularVal && Date.now() < popularVal.expiresAt ? popularVal.value : null,
      cachedRecent: recentVal && Date.now() < recentVal.expiresAt ? recentVal.value : null,
      stats: this.getStats()
    };
  }
}
