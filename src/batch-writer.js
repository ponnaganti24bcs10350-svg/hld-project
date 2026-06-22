export class BatchWriter {
  constructor(onFlushCallback, options = {}) {
    this.onFlushCallback = onFlushCallback; // Function to call when flushing: (aggregatedCounts, recentEvents)
    this.flushIntervalMs = options.flushIntervalMs || 5000; // Default 5 seconds
    this.maxBufferSize = options.maxBufferSize || 100; // Max items before forcing flush

    this.buffer = []; // Array of { query, timestamp }
    this.timer = null;

    // Metrics
    this.totalRawWrites = 0;
    this.totalDbWrites = 0;
  }

  /**
   * Start the periodic background flusher.
   */
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.flush();
    }, this.flushIntervalMs);
  }

  /**
   * Stop the periodic background flusher.
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Adds a search query to the buffer.
   * Forces a flush if the buffer size exceeds maxBufferSize.
   */
  add(query) {
    if (!query) return;
    const cleanQuery = query.trim().toLowerCase();
    
    this.buffer.push({
      query: cleanQuery,
      timestamp: Date.now()
    });
    this.totalRawWrites++;

    if (this.buffer.length >= this.maxBufferSize) {
      console.log(`Buffer reached max size (${this.buffer.length}). Forcing batch flush...`);
      this.flush();
    }
  }

  /**
   * Aggregates the buffered query counts and flushes them.
   */
  flush() {
    if (this.buffer.length === 0) return;

    const currentBatch = [...this.buffer];
    this.buffer = []; // Clear buffer immediately

    // Aggregate counts
    const aggregation = {};
    for (const item of currentBatch) {
      if (!aggregation[item.query]) {
        aggregation[item.query] = 0;
      }
      aggregation[item.query]++;
    }

    const uniqueQueriesCount = Object.keys(aggregation).length;
    this.totalDbWrites += uniqueQueriesCount;

    console.log(`Flushing batch of ${currentBatch.length} searches (${uniqueQueriesCount} unique updates to DB).`);

    // Call the database updater
    if (this.onFlushCallback) {
      try {
        this.onFlushCallback(aggregation, currentBatch);
      } catch (err) {
        console.error('Error during batch flush callback:', err);
      }
    }
  }

  /**
   * Returns write metrics and reduction efficiency.
   */
  getStats() {
    const savings = this.totalRawWrites > 0
      ? ((this.totalRawWrites - this.totalDbWrites) / this.totalRawWrites) * 100
      : 0;

    return {
      pendingBufferCount: this.buffer.length,
      totalRawWrites: this.totalRawWrites,
      totalDbWrites: this.totalDbWrites,
      writeReductionRate: parseFloat(savings.toFixed(2))
    };
  }
}
