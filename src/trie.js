class TrieNode {
  constructor() {
    this.children = {};
    this.isWord = false;
    this.word = null;
    this.count = 0;
    this.recentScore = 0;
    this.topSuggestionsPopular = []; // Cache of top 10: [{ word, count, recentScore }]
    this.topSuggestionsRecent = [];  // Cache of top 10: [{ word, count, recentScore }]
  }
}

export class Trie {
  constructor() {
    this.root = new TrieNode();
    this.recentWindowMs = 2 * 60 * 1000; // 2 minutes window for demo
    this.recentWeight = 1000; // Weight multiplier for recent searches
  }

  /**
   * Basic insertion without bubbling.
   * Used during initial bulk loading.
   */
  insert(word, count = 0) {
    if (!word) return;
    let node = this.root;
    for (const char of word) {
      if (!node.children[char]) {
        node.children[char] = new TrieNode();
      }
      node = node.children[char];
    }
    node.isWord = true;
    node.word = word;
    node.count += count;
    node.recentScore = node.count; // initially recentScore = count
  }

  /**
   * Performs a single bottom-up pass to populate the Top-10 suggestions at every node.
   * Extremely efficient: O(N * K log K) where K = 10.
   */
  buildCachedSuggestions() {
    const dfs = (node) => {
      let candidates = [];
      
      // If this node represents a complete word, add it
      if (node.isWord) {
        candidates.push({
          word: node.word,
          count: node.count,
          recentScore: node.recentScore
        });
      }

      // Recursively collect from all children
      for (const char in node.children) {
        const child = node.children[char];
        dfs(child);
        candidates.push(...child.topSuggestionsPopular);
      }

      // Deduplicate candidates by word (keep highest count)
      const uniqueMap = new Map();
      for (const c of candidates) {
        const existing = uniqueMap.get(c.word);
        if (!existing || existing.count < c.count) {
          uniqueMap.set(c.word, c);
        }
      }
      const uniqueCandidates = Array.from(uniqueMap.values());

      // Build Popular: sort by count desc, then alphabetically
      node.topSuggestionsPopular = uniqueCandidates
        .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
        .slice(0, 10);

      // Build Recent: sort by recentScore desc, then alphabetically
      node.topSuggestionsRecent = uniqueCandidates
        .sort((a, b) => b.recentScore - a.recentScore || a.word.localeCompare(b.word))
        .slice(0, 10);
    };

    dfs(this.root);
  }

  /**
   * Search for prefix and return suggestions.
   * Time complexity: O(L) where L is prefix length.
   */
  getSuggestions(prefix, mode = 'popular') {
    if (!prefix) {
      // For empty input, return top queries at root
      const rootNode = this.root;
      return mode === 'recent' ? rootNode.topSuggestionsRecent : rootNode.topSuggestionsPopular;
    }

    const cleanPrefix = prefix.toLowerCase();
    let node = this.root;
    for (const char of cleanPrefix) {
      if (!node.children[char]) {
        return []; // No matches
      }
      node = node.children[char];
    }

    return mode === 'recent' ? node.topSuggestionsRecent : node.topSuggestionsPopular;
  }

  /**
   * Update a query's count and/or recency, then bubble up the changes.
   * This keeps the cache consistent without rebuilding the whole Trie.
   */
  updateWord(word, countDelta, recentSearchesHistory) {
    if (!word) return;
    const cleanWord = word.toLowerCase();

    // 1. Traverse down to the word node, creating path nodes if missing
    let node = this.root;
    const path = [node];
    for (const char of cleanWord) {
      if (!node.children[char]) {
        node.children[char] = new TrieNode();
      }
      node = node.children[char];
      path.push(node);
    }

    node.isWord = true;
    node.word = cleanWord;
    node.count += countDelta;

    // 2. Calculate new recentScore for this word
    // Count matches in history
    const now = Date.now();
    const recentCount = recentSearchesHistory.filter(
      h => h.query === cleanWord && (now - h.timestamp) < this.recentWindowMs
    ).length;

    node.recentScore = node.count + (recentCount * this.recentWeight);

    // 3. Bubble up: update cached suggestions in ancestor nodes (reverse path)
    const item = {
      word: node.word,
      count: node.count,
      recentScore: node.recentScore
    };

    // Bubble up starting from the leaf node's ancestors
    for (let i = path.length - 1; i >= 0; i--) {
      const ancestor = path[i];

      // Update Popular list
      this._updateSuggestionList(ancestor.topSuggestionsPopular, item, 'count');
      // Update Recent list
      this._updateSuggestionList(ancestor.topSuggestionsRecent, item, 'recentScore');
    }
  }

  /**
   * Recalculates the recent scores for all queries in the active history
   * and updates their ancestors. Also handles decaying expired ones.
   */
  refreshRecencyScores(recentSearchesHistory) {
    const now = Date.now();
    const queriesToUpdate = new Set();

    // Collect all queries in history (to recalculate scores)
    for (const h of recentSearchesHistory) {
      queriesToUpdate.add(h.query);
    }

    // Also look at current top suggestions in root and descendants that might need decay
    const collectCachedWords = (node, depth = 0) => {
      if (depth > 2) return; // Keep depth shallow to avoid heavy tree traversal
      for (const item of node.topSuggestionsRecent) {
        if (item.recentScore > item.count) {
          queriesToUpdate.add(item.word);
        }
      }
      for (const char in node.children) {
        collectCachedWords(node.children[char], depth + 1);
      }
    };
    collectCachedWords(this.root);

    // Update each query
    for (const word of queriesToUpdate) {
      this.updateWord(word, 0, recentSearchesHistory);
    }
  }

  /**
   * Helper to merge/insert an item into a sorted top 10 list
   */
  _updateSuggestionList(list, item, key) {
    const idx = list.findIndex(x => x.word === item.word);
    if (idx !== -1) {
      // Item is already in the list, update its values
      list[idx].count = item.count;
      list[idx].recentScore = item.recentScore;
    } else {
      // Item is not in the list, add it
      list.push({ ...item });
    }

    // Sort: desc by key, then asc by word
    list.sort((a, b) => b[key] - a[key] || a.word.localeCompare(b.word));

    // Keep top 10
    if (list.length > 10) {
      list.splice(10);
    }
  }
}
