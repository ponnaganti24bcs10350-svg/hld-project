# AetherType: High-Performance Distributed Search Typeahead

AetherType is a state-of-the-art Search Typeahead System designed for ultra-low latency reads and optimized write performance. Built as a mock-distributed environment, it implements an **In-Memory Trie Database** with cached prefix listings, a **Consistent Hashing Ring** for distributed cache routing, a **Batch Write Buffer** to reduce database write operations, and a **Recency-Aware (Trending) Ranking Engine**.

This project contains both a backend REST API server and a visual dashboard that monitors and visualizes the system's internal behaviors in real time.

---

## System Architecture

```mermaid
graph TD
    User([User UI]) -->|1. Type prefix / GET /suggest| CacheMgr[Cache Manager]
    User -->|4. Search / POST /search| BatchWriter[Batch Writer]
    
    CacheMgr -->|2. Route via Hash| Ring[Consistent Hash Ring]
    Ring -->|3a. Cache Hit| User
    Ring -->|3b. Cache Miss| TrieDB[In-Memory Trie DB]
    TrieDB -->|Update Cache| Ring
    
    BatchWriter -->|5. Aggregate & Buffer| Queue[Buffer Queue]
    Queue -->|6. Periodic Flush| TrieDB
    TrieDB -->|7. Persist Snapshot| Disk[(Disk: db.json)]
```

### Core Design Components

1. **In-Memory Trie with Node-Level Cache Caching (`src/trie.js`)**:
   - Matches search prefixes in $O(L)$ time, where $L$ is the prefix length.
   - To avoid tree traversals on read requests, each node caches its top 10 matching suggestions for both **Overall Popularity** and **Recent Trends**.
   - Bottom-up indexing builds these lists in a single $O(N \cdot K \log K)$ post-order pass during database boot.
   - Modifications bubble up dynamically, recalculating and updating lists for ancestor nodes on the fly.

2. **Consistent Hashing Cache Ring (`src/consistent-hash.js`)**:
   - Maps prefixes onto a 32-bit integer ring $[0, 2^{32}-1]$ using FNV-1a hashing.
   - Distributes cache entries across logical nodes (`CacheNode-A`, `CacheNode-B`, `CacheNode-C`).
   - Employs **20 Virtual Nodes per physical node** to balance cache distribution evenly.
   - Supports active node additions/removals and binary search key resolution.

3. **Cache Manager (`src/cache-manager.js`)**:
   - Manages caches on logical nodes, simulating distributed cache storage.
   - Enforces configurable Time-To-Live (TTL) expiration (30 seconds) and LRU eviction.
   - Actively invalidates matching prefix paths during database writes.

4. **Batch Writer (`src/batch-writer.js`)**:
   - Collects queries in memory, aggregating duplicate items (e.g. 50 searches for "iphone" are merged to a single +50 database increment).
   - Flushes periodically (every 5 seconds) or when the queue hits its max size (50 unique queries).
   - Drastically reduces database write operations.

5. **Persistence Layer (`src/db.js`)**:
   - Reads the raw dataset (`dataset.csv`) on first startup.
   - Serializes states to a flat key-value query snapshot (`db.json`) on write flushes to enable sub-second server reboots.

---

## Setup & Running Locally

### Prerequisites
- Node.js (version 18 or above recommended)
- npm

### 1. Install Dependencies
```bash
npm install
```

### 2. Generate Dataset
Generates `data/dataset.csv` containing **100,000 unique queries** distributed with realistic Zipfian (power-law) search counts:
```bash
npm run generate-dataset
```

### 3. Load & Ingest Dataset
Verifies that the CSV is properly indexed into the Trie and creates the initial database snapshot `data/db.json`:
```bash
npm run load-dataset
```

### 4. Run Automated Tests & Benchmarks
Performs programmatic verification of the Trie, Consistent Hashing Ring, Caching TTLs, Batch Writes, Recency scoring, and measures p95 read latency:
```bash
npm test
```

### 5. Start Backend Server
Starts the Express server on port `3000`:
```bash
npm start
```
Open [http://localhost:3000](http://localhost:3000) in your web browser to access the dashboard.

---

## API Documentation

### 1. Suggest API
Returns up to 10 prefix-matching suggestions, sorted by count/score descending.
- **Endpoint**: `GET /suggest`
- **Query Parameters**:
  - `q` (string): The search prefix.
  - `mode` (string): `popular` (Overall Popularity) or `recent` (Trending/Recency-Aware).
- **Example**: `GET /suggest?q=iph&mode=popular`
- **Response**:
  ```json
  {
    "query": "iph",
    "mode": "popular",
    "cacheHit": false,
    "latencyMs": 0.054,
    "suggestions": [
      { "word": "iphone charger", "count": 1806, "recentScore": 1806 },
      { "word": "iphone pro", "count": 1715, "recentScore": 1715 }
    ]
  }
  ```

### 2. Search Submission API
Submits a query to the batch write buffer.
- **Endpoint**: `POST /search`
- **Body**: `{ "query": "iphone" }`
- **Response**:
  ```json
  { "message": "Searched" }
  ```

### 3. Cache Debug API
Returns cache routing and node information for a prefix.
- **Endpoint**: `GET /cache/debug?prefix=<prefix>`
- **Response**:
  ```json
  {
    "prefix": "iph",
    "routedNode": "CacheNode-B",
    "ringHash": 2409748468,
    "cachedPopular": [...],
    "cachedRecent": null,
    "stats": { ... }
  }
  ```

### 4. System Stats API
Returns metrics for database operations, caches, batch buffers, latencies, and trending states.
- **Endpoint**: `GET /stats`

---

## Performance Report & Verification

Programmatic tests run under `npm test` report the following results:

### 1. Read Latency
- **Average Read Latency**: **0.0004 ms** (Sub-microsecond)
- **p50 Read Latency**: **0.0003 ms**
- **p95 Read Latency**: **0.0007 ms**
- *Explanation*: By caching the top 10 suggestions directly on each Trie node, prefix resolution is a simple $O(L)$ traversal without tree recursion, achieving extreme performance that scales independently of dataset size.

### 2. Cache Hit Rate
- *First Query*: Misses, fetches from Trie DB, and caches result in the assigned Consistent Hashing node.
- *Subsequent Queries*: Hit the cache directly, bypassing Trie lookups.
- *Eviction*: Employs a 30s TTL. Proactively invalidates relevant caches on database writes.

### 3. Write Reduction Rate
- *Simulated Load*: 10 repeated searches for a subset of queries.
- *Database Commits*: 3 writes.
- *Write Reduction Rate*: **70.00%**
- *Explanation*: The batch buffer groups and aggregates updates, scaling down database writes from $O(Requests)$ to $O(Unique\_Queries\_Per\_Window)$.

---

## Key System Design Decisions

### 1. Consistent Hashing ring
- **Why**: Distributes the prefix space uniformly across cache nodes. Virtual nodes (20/node) prevent "hot spots" (where one server handles disproportionate traffic).
- **Behavior**: Typing "i" hashes to Node A, while "ip" hashes to Node B, dispersing autocomplete workloads evenly across the cluster.

### 2. Trending searches & Recency Ranking
- **Formula**: `recentScore = allTimeCount + Weight * recentCount`
- **Why**: Purely historical queries permanently block new trends. Using an exponential weight boost ($W=1000$) for searches in the sliding window (2 minutes) allows new topics to immediately shoot to trending status.
- **Decay**: The background loop periodically recalculates scores, returning queries to their base historical ranking once active search spikes cool down.

### 3. Batching Failure Trade-offs & Recovery
- **Trade-off**: Using an in-memory batch writer delays data persistence. If the server crashes, searches buffered in the last 5 seconds are lost.
- **Resolution**:
  - **Graceful Shutdown**: The server listens to `SIGINT` / `SIGTERM` signals. Upon shutdown, it flushes the buffer and snapshots the DB state.
  - **Replay Logs (Alternative)**: For critical systems, writes can be appended synchronously to a write-ahead log (WAL) on disk, and aggregated in-memory asynchronously. This guarantees durability while preserving write performance.
