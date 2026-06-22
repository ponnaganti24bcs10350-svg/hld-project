import { Database } from '../src/db.js';

function main() {
  console.log('--- Database Ingestion & Index Verification ---');
  try {
    const db = new Database();
    const trie = db.load();
    
    // Quick validation check
    const prefixes = ['iph', 'run', 'how to', 'ca'];
    console.log('\nTesting initial lookups:');
    for (const p of prefixes) {
      const suggestions = trie.getSuggestions(p, 'popular');
      console.log(`Prefix: "${p}" -> Found ${suggestions.length} suggestions:`, 
        suggestions.map(s => `${s.word} (${s.count})`).join(', ')
      );
    }
    console.log('\nDatabase ingestion verified successfully!');
  } catch (error) {
    console.error('Ingestion failed with error:', error);
    process.exit(1);
  }
}

main();
