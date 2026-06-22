import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Data categories to generate a rich set of keywords
const categories = {
  tech: {
    brands: ['iphone', 'macbook', 'ipad', 'samsung galaxy', 'pixel', 'playstation', 'nintendo switch', 'xbox', 'dell xps', 'thinkpad', 'airpods', 'apple watch', 'kindle'],
    nouns: ['charger', 'case', 'pro', 'max', 'screen protector', 'keyboard', 'mouse', 'monitor', 'laptop', 'tablet', 'phone', 'headphones', 'accessories'],
    adjectives: ['cheap', 'best', 'refurbished', 'wireless', 'bluetooth', 'fast charging', 'usb c', 'gaming', 'noise cancelling', 'waterproof']
  },
  dev: {
    verbs: ['how to build', 'how to learn', 'how to fix', 'how to run', 'what is', 'why is my', 'how does', 'getting started with'],
    subjects: ['react', 'nextjs', 'typescript', 'javascript', 'python', 'rust', 'go lang', 'docker', 'kubernetes', 'sqlite', 'mongodb', 'postgresql', 'tailwind css', 'node js', 'express js', 'github', 'git', 'chatgpt api', 'machine learning', 'neural network', 'agentic coding'],
    contexts: ['tutorial', 'documentation', 'error', 'example', 'crash', 'performance', 'for beginners', 'in 2026', 'alternative', 'vs', 'configuration', 'setup']
  },
  shopping: {
    items: ['running shoes', 'coffee maker', 'desk chair', 'standing desk', 'water bottle', 'backpack', 'sunglasses', 'hoodie', 't-shirt', 'sneakers', 'yoga mat', 'blender', 'air fryer', 'vacuum cleaner', 'mechanical keyboard'],
    modifiers: ['ergonomic', 'insulated', 'leather', 'cotton', 'unisex', 'organic', 'stainless steel', 'portable', 'electric', 'smart', 'minimalist']
  },
  recipes: {
    dishes: ['pasta', 'pizza', 'chicken curry', 'chocolate chip cookies', 'banana bread', 'salad', 'soup', 'smoothie', 'pancakes', 'tacos', 'ramen', 'burger', 'sushi'],
    styles: ['easy', 'quick', 'healthy', 'vegan', 'keto', 'gluten free', 'homemade', 'creamy', 'spicy', 'one pot', 'air fryer', 'instant pot']
  },
  travel: {
    verbs: ['best things to do in', 'flights to', 'hotels in', 'travel guide to', 'weekend trip to', 'budget travel in'],
    destinations: ['tokyo', 'paris', 'new york', 'london', 'rome', 'kyoto', 'iceland', 'switzerland', 'bali', 'barcelona', 'hawaii', 'amsterdam', 'singapore']
  }
};

function generateQueryCombinations() {
  const queries = new Set();

  // 1. Tech Product Queries (e.g. "best iphone charger", "cheap macbook pro case")
  const tech = categories.tech;
  for (const brand of tech.brands) {
    queries.add(brand);
    for (const noun of tech.nouns) {
      queries.add(`${brand} ${noun}`);
      for (const adj of tech.adjectives) {
        queries.add(`${adj} ${brand}`);
        queries.add(`${brand} ${noun} ${adj}`);
        queries.add(`${adj} ${brand} ${noun}`);
      }
    }
  }

  // 2. Developer/Programming Queries (e.g. "how to learn react tutorial", "nextjs vs react")
  const dev = categories.dev;
  for (const verb of dev.verbs) {
    for (const sub of dev.subjects) {
      queries.add(`${verb} ${sub}`);
      for (const ctx of dev.contexts) {
        queries.add(`${verb} ${sub} ${ctx}`);
      }
    }
  }
  for (const sub1 of dev.subjects) {
    for (const sub2 of dev.subjects) {
      if (sub1 !== sub2) {
        queries.add(`${sub1} vs ${sub2}`);
      }
    }
  }

  // 3. Shopping queries (e.g. "ergonomic standing desk", "insulated water bottle cheap")
  const shop = categories.shopping;
  for (const item of shop.items) {
    queries.add(item);
    for (const mod of shop.modifiers) {
      queries.add(`${mod} ${item}`);
      queries.add(`${item} ${mod}`);
      queries.add(`best ${mod} ${item}`);
      queries.add(`cheap ${item}`);
    }
  }

  // 4. Recipes (e.g. "easy banana bread recipe", "healthy vegan chicken curry")
  const rec = categories.recipes;
  for (const dish of rec.dishes) {
    queries.add(dish);
    queries.add(`${dish} recipe`);
    for (const style of rec.styles) {
      queries.add(`${style} ${dish}`);
      queries.add(`${style} ${dish} recipe`);
      queries.add(`how to make ${style} ${dish}`);
    }
  }

  // 5. Travel (e.g. "best things to do in tokyo", "hotels in paris budget")
  const trav = categories.travel;
  for (const verb of trav.verbs) {
    for (const dest of trav.destinations) {
      queries.add(`${verb} ${dest}`);
      queries.add(`${verb} ${dest} budget`);
    }
  }

  return Array.from(queries);
}

function main() {
  console.log('Generating queries...');
  let rawQueries = generateQueryCombinations();
  console.log(`Generated base pool of ${rawQueries.length} unique queries.`);

  // If we don't have 100,000, we'll fill with suffix extensions
  const prefixes = ['my', 'top', 'new', 'simple', 'pro', 'modern', 'free', 'basic', 'advanced', 'custom'];
  let index = 0;
  while (rawQueries.length < 105000) {
    const baseQuery = rawQueries[index % rawQueries.length];
    const prefix = prefixes[Math.floor(index / rawQueries.length) % prefixes.length];
    rawQueries.push(`${prefix} ${baseQuery}`);
    index++;
  }

  // Deduplicate and slice to exactly 100,000
  let uniqueQueries = Array.from(new Set(rawQueries));
  if (uniqueQueries.length > 100000) {
    uniqueQueries = uniqueQueries.slice(0, 100000);
  }
  console.log(`Final unique queries: ${uniqueQueries.length}`);

  // Shuffle queries to distribute patterns randomly
  uniqueQueries.sort(() => Math.random() - 0.5);

  // Generate Zipfian popularity counts
  // Count(i) = C / (i + 1)^alpha
  // We'll set C = 500,000 and alpha = 0.75 for a nice realistic distribution
  const C = 500000;
  const alpha = 0.75;

  const dataDir = path.join(__dirname, '../data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const csvPath = path.join(dataDir, 'dataset.csv');
  const writeStream = fs.createWriteStream(csvPath);

  writeStream.write('query,count\n');

  for (let i = 0; i < uniqueQueries.length; i++) {
    // Generate power-law distribution
    const count = Math.max(5, Math.floor(C / Math.pow(i + 1, alpha)));
    const query = uniqueQueries[i].replace(/"/g, '""'); // CSV escape double quotes
    writeStream.write(`"${query}",${count}\n`);
  }

  writeStream.end(() => {
    console.log(`Successfully generated 100,000 queries at: ${csvPath}`);
  });
}

main();
