import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Trie } from './trie.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.join(__dirname, '../data/db.json');
const CSV_PATH = path.join(__dirname, '../data/dataset.csv');

export class Database {
  constructor() {
    this.dbReads = 0;
    this.dbWrites = 0;
    this.recentHistory = [];
  }

  incrementReads() {
    this.dbReads++;
  }

  incrementWrites() {
    this.dbWrites++;
  }

  getStats() {
    return {
      dbReads: this.dbReads,
      dbWrites: this.dbWrites
    };
  }

  /**
   * Helper to parse a line from dataset.csv
   */
  parseCSVLine(line) {
    if (!line) return null;
    let query = '';
    let countStr = '';

    if (line.startsWith('"')) {
      const lastCommaIdx = line.lastIndexOf(',');
      if (lastCommaIdx === -1) return null;
      let qPart = line.substring(0, lastCommaIdx);
      countStr = line.substring(lastCommaIdx + 1);
      
      if (qPart.startsWith('"') && qPart.endsWith('"')) {
        qPart = qPart.substring(1, qPart.length - 1);
      }
      query = qPart.replace(/""/g, '"');
    } else {
      const parts = line.split(',');
      if (parts.length < 2) return null;
      countStr = parts.pop();
      query = parts.join(',');
    }

    const count = parseInt(countStr, 10);
    return {
      query: query.trim().toLowerCase(),
      count: isNaN(count) ? 0 : count
    };
  }

  /**
   * Loads the database. If db.json exists, load from snapshot.
   * If not, load from dataset.csv and create a snapshot.
   */
  load() {
    console.log('Loading database...');
    const startTime = Date.now();
    const trie = new Trie();

    if (fs.existsSync(DB_PATH)) {
      console.log(`Loading from database snapshot: ${DB_PATH}`);
      try {
        const raw = fs.readFileSync(DB_PATH, 'utf-8');
        const data = JSON.parse(raw);
        
        this.recentHistory = data.recentHistory || [];
        this.dbReads = data.stats?.dbReads || 0;
        this.dbWrites = data.stats?.dbWrites || 0;

        const queries = data.queries || {};
        let count = 0;
        for (const word in queries) {
          trie.insert(word, queries[word]);
          count++;
        }

        console.log(`Loaded ${count} queries from snapshot.`);
      } catch (err) {
        console.error('Error loading snapshot, falling back to CSV:', err);
        this.loadFromCSV(trie);
      }
    } else {
      this.loadFromCSV(trie);
    }

    console.log('Building cached suggestions inside Trie...');
    trie.buildCachedSuggestions();
    
    // If we have history, apply it to the recent ranking scores
    if (this.recentHistory.length > 0) {
      trie.refreshRecencyScores(this.recentHistory);
    }

    console.log(`Database loaded in ${Date.now() - startTime}ms.`);
    return trie;
  }

  loadFromCSV(trie) {
    if (!fs.existsSync(CSV_PATH)) {
      throw new Error(`Dataset CSV not found at ${CSV_PATH}. Please run 'npm run generate-dataset' first.`);
    }

    console.log(`Loading from CSV dataset: ${CSV_PATH}`);
    const content = fs.readFileSync(CSV_PATH, 'utf-8');
    const lines = content.split('\n');

    let count = 0;
    // Skip header line (query,count)
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const record = this.parseCSVLine(line);
      if (record && record.query) {
        trie.insert(record.query, record.count);
        count++;
      }
    }

    console.log(`Successfully imported ${count} queries from CSV.`);
    this.save(trie); // Create initial snapshot
  }

  /**
   * Serializes and snapshots the Trie state back to db.json
   */
  save(trie) {
    console.log('Saving database snapshot...');
    const startTime = Date.now();

    // Helper to traverse and extract all words and their counts
    const queries = {};
    const extract = (node) => {
      if (node.isWord) {
        queries[node.word] = node.count;
      }
      for (const char in node.children) {
        extract(node.children[char]);
      }
    };
    extract(trie.root);

    const snapshot = {
      stats: {
        dbReads: this.dbReads,
        dbWrites: this.dbWrites
      },
      recentHistory: this.recentHistory,
      queries
    };

    const dataDir = path.dirname(DB_PATH);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    fs.writeFileSync(DB_PATH, JSON.stringify(snapshot, null, 2), 'utf-8');
    console.log(`Database snapshot saved in ${Date.now() - startTime}ms at: ${DB_PATH}`);
  }
}
